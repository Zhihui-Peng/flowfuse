/**
 * Leader Election Service
 *
 * Implements the leader election algorithm for cluster nodes
 */

const { Op } = require('sequelize')

class LeaderElectionService {
    constructor (clusterService) {
        this.clusterService = clusterService
        this.db = clusterService.db
        this.app = clusterService.app
    }

    /**
     * Performs leader election using a robust algorithm
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID attempting to become leader
     * @param {object} options - Election options
     * @returns {object} - Election result
     */
    async performElection (projectId, nodeId, options = {}) {
        const {
            electionTimeout = 30000,
            heartbeatInterval = 5000
        } = options

        const startTime = Date.now()
        let electionResult = {
            success: false,
            reason: '',
            leaderId: null,
            retryCount: 0
        }

        try {
            while (Date.now() - startTime < electionTimeout) {
                electionResult.retryCount++

                // Get current cluster state
                const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                    where: { project_id: projectId }
                })

                if (!clusterStatus) {
                    // No cluster status exists, first node becomes leader
                    await this.db.models.ProjectClusterStatus.create({
                        project_id: projectId,
                        leader_node_id: nodeId,
                        leader_node_started_at: new Date(),
                        heartbeat_timestamp: new Date(),
                        last_heartbeat_from: nodeId,
                        cluster_config: {
                            election_interval: 10000,
                            heartbeat_interval: heartbeatInterval,
                            leader_timeout: 15000
                        }
                    })

                    electionResult.success = true
                    electionResult.leaderId = nodeId
                    electionResult.reason = 'First node in cluster'
                    return electionResult
                }

                // Determine leader timeout from config or default
                const leaderTimeout = clusterStatus.cluster_config?.leader_timeout || 15000
                const isLeaderAlive = this._isNodeAlive(clusterStatus.heartbeat_timestamp, leaderTimeout)

                if (!isLeaderAlive) {
                    // Current leader is dead, attempt to become leader
                    const acquired = await this._attemptLeadershipAcquisition(
                        projectId,
                        nodeId,
                        clusterStatus,
                        leaderTimeout
                    )

                    if (acquired) {
                        electionResult.success = true
                        electionResult.leaderId = nodeId
                        electionResult.reason = 'Previous leader detected as dead'
                        return electionResult
                    }
                } else if (clusterStatus.leader_node_id === nodeId) {
                    // Already the leader
                    electionResult.success = true
                    electionResult.leaderId = nodeId
                    electionResult.reason = 'Already the leader'
                    return electionResult
                } else if (clusterStatus.leader_node_id === null) {
                    // No leader currently, try to become leader
                    const acquired = await this._attemptLeadershipAcquisition(
                        projectId,
                        nodeId,
                        clusterStatus,
                        leaderTimeout
                    )

                    if (acquired) {
                        electionResult.success = true
                        electionResult.leaderId = nodeId
                        electionResult.reason = 'No current leader, acquired leadership'
                        return electionResult
                    }
                }

                // Wait a bit before retrying
                await new Promise(resolve => setTimeout(resolve, 500))
            }

            electionResult.reason = 'Election timeout reached'
            return electionResult
        } catch (error) {
            this.app.log.error(`Election error for project ${projectId}:`, error)
            electionResult.reason = `Error during election: ${error.message}`
            return electionResult
        }
    }

    /**
     * Attempts to acquire leadership for a project
     * @private
     */
    async _attemptLeadershipAcquisition(projectId, nodeId, clusterStatus, leaderTimeout) {
        try {
            const now = new Date()
            
            // Use atomic update to prevent race conditions
            const [updatedRows] = await this.db.models.ProjectClusterStatus.update({
                leader_node_id: nodeId,
                leader_node_started_at: now,
                heartbeat_timestamp: now,
                last_heartbeat_from: nodeId
            }, {
                where: {
                    project_id: projectId,
                    [Op.or]: [
                        { heartbeat_timestamp: { [Op.lt]: new Date(Date.now() - leaderTimeout) } },
                        { leader_node_id: null }
                    ]
                }
            })

            return updatedRows > 0
        } catch (error) {
            this.app.log.error('Error in leadership acquisition attempt:', error)
            return false
        }
    }

    /**
     * Checks if a node is considered alive based on heartbeat timestamp
     * @private
     */
    _isNodeAlive(heartbeatTimestamp, timeoutMs) {
        if (!heartbeatTimestamp) {
            return false
        }
        return (Date.now() - heartbeatTimestamp.getTime()) < timeoutMs
    }

    /**
     * Monitors leader status and handles failover if needed
     */
    async monitorLeaderStatus(projectId, currentLeaderId, options = {}) {
        const {
            checkInterval = 5000,
            onLeaderChange = null
        } = options

        // Get current status
        const currentStatus = await this.clusterService.getClusterStatus(projectId)

        // Check if current leader is still alive
        const leaderTimeout = currentStatus.cluster_config?.leader_timeout || 15000
        const isCurrentLeaderAlive = this._isNodeAlive(
            currentStatus.last_heartbeat, 
            leaderTimeout
        )

        if (!isCurrentLeaderAlive && currentStatus.leader_node_id) {
            this.app.log.info(`Leader ${currentStatus.leader_node_id} for project ${projectId} is dead, starting election`)
            
            // Current leader is dead, try to become leader if this is the monitoring node
            if (currentLeaderId) {
                const electionResult = await this.performElection(projectId, currentLeaderId)
                
                if (electionResult.success && onLeaderChange) {
                    await onLeaderChange({
                        projectId,
                        oldLeader: currentStatus.leader_node_id,
                        newLeader: electionResult.leaderId,
                        reason: 'Failover due to leader death'
                    })
                }
                
                return electionResult
            }
        }

        return {
            leaderAlive: isCurrentLeaderAlive,
            currentLeader: currentStatus.leader_node_id
        }
    }

    /**
     * Handles graceful leader transition
     */
    async handleLeaderTransition(projectId, newLeaderId, oldLeaderId, options = {}) {
        try {
            const now = new Date()

            // Update cluster status to reflect new leader
            const [updatedRows] = await this.db.models.ProjectClusterStatus.update({
                leader_node_id: newLeaderId,
                leader_node_started_at: now,
                heartbeat_timestamp: now,
                last_heartbeat_from: newLeaderId
            }, {
                where: { project_id: projectId }
            })

            if (updatedRows > 0) {
                this.app.log.info(`Leadership transferred from ${oldLeaderId} to ${newLeaderId} for project ${projectId}`)
                
                if (options.onTransitionComplete) {
                    await options.onTransitionComplete({
                        projectId,
                        oldLeader: oldLeaderId,
                        newLeader: newLeaderId,
                        timestamp: now
                    })
                }
            }

            return updatedRows > 0
        } catch (error) {
            this.app.log.error(`Error in leader transition for project ${projectId}:`, error)
            throw error
        }
    }
}

module.exports = LeaderElectionService
/**
 * Failover Service
 *
 * Handles failover operations when the leader node fails
 */

class FailoverService {
    constructor (clusterService, leaderElectionService, heartbeatService) {
        this.clusterService = clusterService
        this.leaderElectionService = leaderElectionService
        this.heartbeatService = heartbeatService
        this.app = clusterService.app
        this.db = clusterService.db
        
        // Store active failover monitoring
        this.failoverMonitors = new Map()
    }

    /**
     * Starts failover monitoring for a project
     */
    async startFailoverMonitoring(projectId, nodeId, options = {}) {
        const {
            checkInterval = 8000, // Check slightly more frequently than heartbeat
            onFailoverInitiated = null,
            onNewLeaderElected = null
        } = options

        // Stop any existing monitoring for this project
        this.stopFailoverMonitoring(projectId)

        // Set up periodic failover check
        const timer = setInterval(async () => {
            try {
                await this._checkForFailover(projectId, nodeId, {
                    onFailoverInitiated,
                    onNewLeaderElected
                })
            } catch (error) {
                this.app.log.error(`Error in failover monitoring for project ${projectId}:`, error)
            }
        }, checkInterval)

        this.failoverMonitors.set(projectId, timer)
        
        this.app.log.info(`Failover monitoring started for project ${projectId}`)
    }

    /**
     * Checks for potential failover situations
     * @private
     */
    async _checkForFailover(projectId, currentNodeId, callbacks = {}) {
        const { onFailoverInitiated, onNewLeaderElected } = callbacks

        try {
            const clusterStatus = await this.clusterService.getClusterStatus(projectId)

            // Check if the current leader is still alive
            if (clusterStatus.leader_node_id && !clusterStatus.is_leader_alive) {
                this.app.log.info(`Detecting leader failure for project ${projectId}, leader ${clusterStatus.leader_node_id}`)
                
                if (onFailoverInitiated) {
                    await onFailoverInitiated({
                        projectId,
                        failedLeader: clusterStatus.leader_node_id,
                        timestamp: new Date()
                    })
                }

                // Attempt to elect a new leader
                const electionResult = await this.leaderElectionService.performElection(
                    projectId, 
                    currentNodeId,
                    { electionTimeout: 15000 } // Shorter timeout for failover
                )

                if (electionResult.success && electionResult.leaderId === currentNodeId) {
                    this.app.log.info(`Node ${currentNodeId} became new leader for project ${projectId} after failover`)
                    
                    if (onNewLeaderElected) {
                        await onNewLeaderElected({
                            projectId,
                            oldLeader: clusterStatus.leader_node_id,
                            newLeader: electionResult.leaderId,
                            reason: 'Failover election',
                            timestamp: new Date()
                        })
                    }
                } else if (electionResult.success) {
                    this.app.log.info(`New leader ${electionResult.leaderId} elected for project ${projectId} after failover`)
                    
                    if (onNewLeaderElected) {
                        await onNewLeaderElected({
                            projectId,
                            oldLeader: clusterStatus.leader_node_id,
                            newLeader: electionResult.leaderId,
                            reason: 'Failover election',
                            timestamp: new Date()
                        })
                    }
                } else {
                    this.app.log.warn(`Failover election unsuccessful for project ${projectId}, will retry`)
                }
            }
        } catch (error) {
            this.app.log.error(`Error checking for failover for project ${projectId}:`, error)
        }
    }

    /**
     * Initiates a manual failover for a project
     */
    async initiateFailover(projectId, nodeId, options = {}) {
        const {
            force = false,
            onFailoverComplete = null
        } = options

        try {
            const clusterStatus = await this.clusterService.getClusterStatus(projectId)

            if (!force && clusterStatus.leader_node_id !== nodeId) {
                throw new Error(`Node ${nodeId} is not the leader for project ${projectId}`)
            }

            // Mark the current leader's heartbeat as very old to trigger failover
            await this.db.models.ProjectClusterStatus.update({
                // Set heartbeat to a time that's definitely past the timeout
                heartbeat_timestamp: new Date(Date.now() - 30000) // 30 seconds ago
            }, {
                where: { project_id: projectId }
            })

            this.app.log.info(`Manual failover initiated for project ${projectId} by node ${nodeId}`)

            // Run the election process to select a new leader
            const electionResult = await this.leaderElectionService.performElection(
                projectId,
                nodeId,
                { electionTimeout: 10000 }
            )

            if (onFailoverComplete) {
                await onFailoverComplete({
                    projectId,
                    initiatedBy: nodeId,
                    electionResult,
                    timestamp: new Date()
                })
            }

            return electionResult
        } catch (error) {
            this.app.log.error(`Error initiating failover for project ${projectId}:`, error)
            throw error
        }
    }

    /**
     * Handles graceful shutdown of the current leader
     */
    async gracefulLeaderShutdown(projectId, nodeId) {
        try {
            const clusterStatus = await this.clusterService.getClusterStatus(projectId)

            if (clusterStatus.leader_node_id !== nodeId) {
                throw new Error(`Node ${nodeId} is not the leader for project ${projectId}`)
            }

            // Clear leadership so another node can take over
            const result = await this.clusterService.releaseLeadership(projectId, nodeId)

            if (result) {
                this.app.log.info(`Graceful shutdown completed for leader ${nodeId} of project ${projectId}`)
            } else {
                this.app.log.warn(`Failed to release leadership during graceful shutdown for project ${projectId}`)
            }

            return result
        } catch (error) {
            this.app.log.error(`Error during graceful leader shutdown for project ${projectId}:`, error)
            throw error
        }
    }

    /**
     * Recovers from a failover situation by ensuring proper state
     */
    async recoverFromFailover(projectId, nodeId, options = {}) {
        const {
            onRecoveryComplete = null,
            maxRecoveryTime = 30000 // 30 seconds
        } = options

        const startTime = Date.now()

        while (Date.now() - startTime < maxRecoveryTime) {
            try {
                const clusterStatus = await this.clusterService.getClusterStatus(projectId)

                if (clusterStatus.leader_node_id) {
                    // There is a leader, recovery is complete
                    this.app.log.info(`Recovery complete for project ${projectId}, leader is ${clusterStatus.leader_node_id}`)
                    
                    if (onRecoveryComplete) {
                        await onRecoveryComplete({
                            projectId,
                            currentLeader: clusterStatus.leader_node_id,
                            timestamp: new Date()
                        })
                    }
                    
                    return {
                        success: true,
                        leader: clusterStatus.leader_node_id
                    }
                }

                // Wait a bit before checking again
                await new Promise(resolve => setTimeout(resolve, 1000))
            } catch (error) {
                this.app.log.error(`Error during failover recovery for project ${projectId}:`, error)
                await new Promise(resolve => setTimeout(resolve, 1000))
            }
        }

        // Recovery timeout
        this.app.log.warn(`Recovery timeout for project ${projectId} after ${maxRecoveryTime}ms`)
        return {
            success: false,
            leader: null,
            reason: 'Recovery timeout'
        }
    }

    /**
     * Stops failover monitoring for a project
     */
    stopFailoverMonitoring(projectId) {
        if (this.failoverMonitors.has(projectId)) {
            clearInterval(this.failoverMonitors.get(projectId))
            this.failoverMonitors.delete(projectId)
            this.app.log.info(`Failover monitoring stopped for project ${projectId}`)
        }
    }

    /**
     * Gets the failover status for a project
     */
    async getFailoverStatus(projectId) {
        try {
            const clusterStatus = await this.clusterService.getClusterStatus(projectId)

            return {
                project_id: projectId,
                leader_status: {
                    id: clusterStatus.leader_node_id,
                    is_alive: clusterStatus.is_leader_alive,
                    since: clusterStatus.leader_since
                },
                failover_risk: !clusterStatus.is_leader_alive && !!clusterStatus.leader_node_id,
                last_heartbeat: clusterStatus.last_heartbeat,
                cluster_config: clusterStatus.cluster_config
            }
        } catch (error) {
            this.app.log.error(`Error getting failover status for project ${projectId}:`, error)
            throw error
        }
    }

    /**
     * Gracefully shuts down failover services
     */
    shutdown() {
        // Stop all failover monitoring
        for (const [projectId, timer] of this.failoverMonitors) {
            clearInterval(timer)
        }
        this.failoverMonitors.clear()
    }
}

module.exports = FailoverService
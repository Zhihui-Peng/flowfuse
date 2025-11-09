/**
 * Cluster Service
 * 
 * Provides functionality for managing project clusters, including:
 * - Leader election
 * - Heartbeat management
 * - Distributed locking
 */

const { Op } = require('sequelize')

/**
 * Cluster Service class
 */
class ClusterService {
    constructor (app) {
        this.app = app
        this.db = app.db
    }

    /**
     * Attempts to acquire leadership for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID attempting to become leader
     * @param {object} options - Additional options
     * @returns {boolean} - True if leadership acquired, false otherwise
     */
    async acquireLeadership (projectId, nodeId, options = {}) {
        const { force = false, heartbeatInterval = 10000 } = options

        try {
            // Get current cluster status for the project
            let clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { project_id: projectId }
            })

            const now = new Date()

            if (!clusterStatus) {
                // No cluster status exists, this is the first node
                // Create a new record with this node as leader
                await this.db.models.ProjectClusterStatus.create({
                    project_id: projectId,
                    leader_node_id: nodeId,
                    leader_node_started_at: now,
                    heartbeat_timestamp: now,
                    last_heartbeat_from: nodeId
                })
                return true
            }

            // Check if current leader is still alive
            const leaderTimeout = heartbeatInterval * 3 // Consider leader dead after 3 intervals
            const isLeaderAlive = clusterStatus.heartbeat_timestamp && 
                                 (Date.now() - clusterStatus.heartbeat_timestamp.getTime()) < leaderTimeout

            if (!isLeaderAlive || force) {
                // Current leader is dead or force is true, attempt to become leader
                if (force) {
                    // In force mode, just update to new leader
                    await this.db.models.ProjectClusterStatus.update({
                        leader_node_id: nodeId,
                        leader_node_started_at: now,
                        heartbeat_timestamp: now,
                        last_heartbeat_from: nodeId
                    }, {
                        where: { project_id: projectId }
                    })
                    return true
                } else {
                    // Non-force mode: Use atomic update to prevent race conditions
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
                }
            }

            // Current leader is still alive
            return false
        } catch (error) {
            console.error('Error acquiring leadership:', error)
            throw error
        }
    }

    /**
     * Updates the heartbeat for a node
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID sending heartbeat
     * @returns {boolean} - True if heartbeat was updated successfully
     */
    async sendHeartbeat (projectId, nodeId) {
        try {
            const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { project_id: projectId }
            })

            if (!clusterStatus) {
                // No cluster status exists, create one with this node as leader initially
                await this.db.models.ProjectClusterStatus.create({
                    project_id: projectId,
                    leader_node_id: nodeId,
                    leader_node_started_at: new Date(),
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId
                })
                return true
            }

            // Update heartbeat if this node is the leader or if the leader is unknown
            if (clusterStatus.leader_node_id === nodeId || clusterStatus.leader_node_id === null) {
                await this.db.models.ProjectClusterStatus.update({
                    leader_node_id: nodeId,
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId
                }, {
                    where: { project_id: projectId }
                })
                return true
            }

            // If this node is not the leader, just update the timestamp if the leader is dead
            const leaderTimeout = 30000 // 30 seconds
            const isLeaderAlive = clusterStatus.heartbeat_timestamp &&
                                 (Date.now() - clusterStatus.heartbeat_timestamp.getTime()) < leaderTimeout

            if (!isLeaderAlive) {
                // Leader is dead, try to become leader
                const [updatedRows] = await this.db.models.ProjectClusterStatus.update({
                    leader_node_id: nodeId,
                    leader_node_started_at: new Date(),
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId
                }, {
                    where: {
                        project_id: projectId,
                        heartbeat_timestamp: { [Op.lt]: new Date(Date.now() - leaderTimeout) }
                    }
                })
                return updatedRows > 0
            }

            return false // Not the leader, and current leader is still alive
        } catch (error) {
            console.error('Error sending heartbeat:', error)
            throw error
        }
    }

    /**
     * Gets the current cluster status for a project
     * @param {string} projectId - The project ID
     * @returns {object} - Cluster status object
     */
    async getClusterStatus (projectId) {
        try {
            const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { project_id: projectId }
            })

            if (!clusterStatus) {
                return {
                    project_id: projectId,
                    leader_node_id: null,
                    is_leader: false,
                    leader_since: null,
                    last_heartbeat: null
                }
            }

            const timeoutThreshold = 30000 // 30 seconds
            const isLeaderAlive = clusterStatus.heartbeat_timestamp &&
                                 (Date.now() - clusterStatus.heartbeat_timestamp.getTime()) < timeoutThreshold

            return {
                project_id: projectId,
                leader_node_id: isLeaderAlive ? clusterStatus.leader_node_id : null,
                is_leader_alive: isLeaderAlive,
                leader_since: clusterStatus.leader_node_started_at,
                last_heartbeat: clusterStatus.heartbeat_timestamp
            }
        } catch (error) {
            console.error('Error getting cluster status:', error)
            throw error
        }
    }

    /**
     * Releases leadership for a project
     * @param {string} projectId - The project ID
     * @param {string} nodeId - The node ID releasing leadership
     * @returns {boolean} - True if leadership was released successfully
     */
    async releaseLeadership (projectId, nodeId) {
        try {
            const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { 
                    project_id: projectId,
                    leader_node_id: nodeId 
                }
            })

            if (!clusterStatus) {
                // This node is not the leader
                return false
            }

            // Clear the leader (set to null) to allow another node to take over
            await this.db.models.ProjectClusterStatus.update({
                leader_node_id: null,
                leader_node_started_at: null,
                heartbeat_timestamp: new Date()
            }, {
                where: { project_id: projectId }
            })

            return true
        } catch (error) {
            console.error('Error releasing leadership:', error)
            throw error
        }
    }
}

module.exports = ClusterService
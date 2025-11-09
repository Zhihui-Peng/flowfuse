/**
 * Cluster Controller
 * 
 * Provides API endpoints and business logic for cluster management
 */

const { Op } = require('sequelize')

module.exports = {
    /**
     * Get the cluster status for a project
     */
    async getClusterStatus (app, project) {
        try {
            const clusterStatus = await app.db.models.ProjectClusterStatus.findOne({
                where: { project_id: project.id }
            })

            if (!clusterStatus) {
                return {
                    project_id: project.id,
                    leader_node_id: null,
                    is_leader_alive: false,
                    leader_since: null,
                    last_heartbeat: null
                }
            }

            const timeoutThreshold = 30000 // 30 seconds
            const isLeaderAlive = clusterStatus.heartbeat_timestamp &&
                                 (Date.now() - clusterStatus.heartbeat_timestamp.getTime()) < timeoutThreshold

            return {
                project_id: project.id,
                leader_node_id: isLeaderAlive ? clusterStatus.leader_node_id : null,
                is_leader_alive: isLeaderAlive,
                leader_since: clusterStatus.leader_node_started_at,
                last_heartbeat: clusterStatus.heartbeat_timestamp,
                cluster_config: clusterStatus.cluster_config
            }
        } catch (error) {
            app.log.error(`Error getting cluster status for project ${project.id}: ${error}`)
            throw error
        }
    },

    /**
     * Attempt to acquire leadership for a project
     */
    async acquireLeadership (app, project, nodeId, options = {}) {
        try {
            const { force = false, heartbeatInterval = 10000 } = options

            // Get current cluster status for the project
            let clusterStatus = await app.db.models.ProjectClusterStatus.findOne({
                where: { project_id: project.id }
            })

            const now = new Date()

            if (!clusterStatus) {
                // No cluster status exists, this is the first node
                // Create a new record with this node as leader
                await app.db.models.ProjectClusterStatus.create({
                    project_id: project.id,
                    leader_node_id: nodeId,
                    leader_node_started_at: now,
                    heartbeat_timestamp: now,
                    last_heartbeat_from: nodeId,
                    cluster_config: options.clusterConfig || null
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
                    await app.db.models.ProjectClusterStatus.update({
                        leader_node_id: nodeId,
                        leader_node_started_at: now,
                        heartbeat_timestamp: now,
                        last_heartbeat_from: nodeId,
                        cluster_config: options.clusterConfig || clusterStatus.cluster_config
                    }, {
                        where: { project_id: project.id }
                    })
                    return true
                } else {
                    // Non-force mode: Use atomic update to prevent race conditions
                    const [updatedRows] = await app.db.models.ProjectClusterStatus.update({
                        leader_node_id: nodeId,
                        leader_node_started_at: now,
                        heartbeat_timestamp: now,
                        last_heartbeat_from: nodeId,
                        cluster_config: options.clusterConfig || clusterStatus.cluster_config
                    }, {
                        where: {
                            project_id: project.id,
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
            app.log.error(`Error acquiring leadership for project ${project.id}: ${error}`)
            throw error
        }
    },

    /**
     * Send heartbeat from a node
     */
    async sendHeartbeat (app, project, nodeId) {
        try {
            const clusterStatus = await app.db.models.ProjectClusterStatus.findOne({
                where: { project_id: project.id }
            })

            if (!clusterStatus) {
                // No cluster status exists, create one with this node as leader initially
                await app.db.models.ProjectClusterStatus.create({
                    project_id: project.id,
                    leader_node_id: nodeId,
                    leader_node_started_at: new Date(),
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId
                })
                return true
            }

            // Update heartbeat if this node is the leader or if the leader is unknown
            if (clusterStatus.leader_node_id === nodeId || clusterStatus.leader_node_id === null) {
                await app.db.models.ProjectClusterStatus.update({
                    leader_node_id: nodeId,
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId
                }, {
                    where: { project_id: project.id }
                })
                return true
            }

            // If this node is not the leader, just update the timestamp if the leader is dead
            const leaderTimeout = 30000 // 30 seconds
            const isLeaderAlive = clusterStatus.heartbeat_timestamp &&
                                 (Date.now() - clusterStatus.heartbeat_timestamp.getTime()) < leaderTimeout

            if (!isLeaderAlive) {
                // Leader is dead, try to become leader
                const [updatedRows] = await app.db.models.ProjectClusterStatus.update({
                    leader_node_id: nodeId,
                    leader_node_started_at: new Date(),
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId
                }, {
                    where: {
                        project_id: project.id,
                        heartbeat_timestamp: { [Op.lt]: new Date(Date.now() - leaderTimeout) }
                    }
                })
                return updatedRows > 0
            }

            return false // Not the leader, and current leader is still alive
        } catch (error) {
            app.log.error(`Error sending heartbeat for project ${project.id}: ${error}`)
            throw error
        }
    },

    /**
     * Release leadership for a project
     */
    async releaseLeadership (app, project, nodeId) {
        try {
            const clusterStatus = await app.db.models.ProjectClusterStatus.findOne({
                where: { 
                    project_id: project.id,
                    leader_node_id: nodeId 
                }
            })

            if (!clusterStatus) {
                // This node is not the leader
                return false
            }

            // Clear the leader (set to null) to allow another node to take over
            await app.db.models.ProjectClusterStatus.update({
                leader_node_id: null,
                leader_node_started_at: null,
                heartbeat_timestamp: new Date()
            }, {
                where: { project_id: project.id }
            })

            return true
        } catch (error) {
            app.log.error(`Error releasing leadership for project ${project.id}: ${error}`)
            throw error
        }
    }
}
/**
 * Heartbeat Service
 *
 * Manages heartbeat functionality for cluster nodes
 */

class HeartbeatService {
    constructor (clusterService) {
        this.clusterService = clusterService
        this.app = clusterService.app
        this.db = clusterService.db
        
        // Store active heartbeat timers
        this.heartbeatTimers = new Map()
        this.monitoringTimers = new Map()
    }

    /**
     * Starts sending heartbeats for a project node
     */
    async startHeartbeat(projectId, nodeId, options = {}) {
        const {
            interval = 5000, // 5 seconds default
            onHeartbeatFailure = null
        } = options

        // Stop any existing heartbeat for this project
        this.stopHeartbeat(projectId)

        // Send initial heartbeat
        const initialSuccess = await this.sendHeartbeat(projectId, nodeId)
        if (!initialSuccess && onHeartbeatFailure) {
            await onHeartbeatFailure({ projectId, nodeId, attempt: 'initial' })
        }

        // Set up periodic heartbeat
        const timer = setInterval(async () => {
            try {
                const success = await this.sendHeartbeat(projectId, nodeId)
                
                if (!success && onHeartbeatFailure) {
                    await onHeartbeatFailure({ projectId, nodeId, attempt: 'periodic' })
                }
            } catch (error) {
                this.app.log.error(`Heartbeat error for project ${projectId}, node ${nodeId}:`, error)
                
                if (onHeartbeatFailure) {
                    await onHeartbeatFailure({ 
                        projectId, 
                        nodeId, 
                        error: error.message,
                        attempt: 'periodic' 
                    })
                }
            }
        }, interval)

        this.heartbeatTimers.set(projectId, timer)
        
        this.app.log.info(`Heartbeat started for project ${projectId}, node ${nodeId}`)
    }

    /**
     * Sends a single heartbeat
     */
    async sendHeartbeat(projectId, nodeId) {
        try {
            const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { project_id: projectId }
            })

            if (!clusterStatus) {
                // Create initial cluster status if it doesn't exist
                await this.db.models.ProjectClusterStatus.create({
                    project_id: projectId,
                    leader_node_id: null,
                    leader_node_started_at: null,
                    heartbeat_timestamp: new Date(),
                    last_heartbeat_from: nodeId,
                    cluster_config: {
                        election_interval: 10000,
                        heartbeat_interval: 5000,
                        leader_timeout: 15000
                    }
                })
                return true
            }

            // Update heartbeat timestamp and last_heartbeat_from
            await this.db.models.ProjectClusterStatus.update({
                last_heartbeat_from: nodeId,
                heartbeat_timestamp: new Date()
            }, {
                where: { project_id: projectId }
            })

            return true
        } catch (error) {
            this.app.log.error(`Error sending heartbeat for project ${projectId}:`, error)
            return false
        }
    }

    /**
     * Stops heartbeats for a project
     */
    stopHeartbeat(projectId) {
        if (this.heartbeatTimers.has(projectId)) {
            clearInterval(this.heartbeatTimers.get(projectId))
            this.heartbeatTimers.delete(projectId)
            this.app.log.info(`Heartbeat stopped for project ${projectId}`)
        }
    }

    /**
     * Starts monitoring heartbeats from all nodes in a cluster to detect failures
     */
    async startHeartbeatMonitoring(projectId, options = {}) {
        const {
            checkInterval = 10000, // 10 seconds default
            onNodeFailure = null,
            onNodeRecovery = null
        } = options

        // Stop any existing monitoring for this project
        this.stopHeartbeatMonitoring(projectId)

        // Set up periodic monitoring
        const timer = setInterval(async () => {
            try {
                await this._performHeartbeatCheck(projectId, {
                    onNodeFailure,
                    onNodeRecovery
                })
            } catch (error) {
                this.app.log.error(`Error in heartbeat monitoring for project ${projectId}:`, error)
            }
        }, checkInterval)

        this.monitoringTimers.set(projectId, timer)
        
        this.app.log.info(`Heartbeat monitoring started for project ${projectId}`)
    }

    /**
     * Performs a single heartbeat check to detect node failures
     * @private
     */
    async _performHeartbeatCheck(projectId, callbacks = {}) {
        const { onNodeFailure, onNodeRecovery } = callbacks

        try {
            const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { project_id: projectId }
            })

            if (!clusterStatus) {
                return // No cluster status to monitor
            }

            const leaderTimeout = clusterStatus.cluster_config?.leader_timeout || 15000
            const isLeaderAlive = this._isNodeAlive(clusterStatus.heartbeat_timestamp, leaderTimeout)

            // Check if the leader is still alive
            if (!isLeaderAlive && clusterStatus.leader_node_id) {
                this.app.log.info(`Leader ${clusterStatus.leader_node_id} is not responding for project ${projectId}`)
                
                if (onNodeFailure) {
                    await onNodeFailure({
                        projectId,
                        nodeId: clusterStatus.leader_node_id,
                        type: 'leader',
                        reason: 'Heartbeat timeout'
                    })
                }
            }

            // If we have a last_heartbeat_from that's different from leader, check it too
            if (clusterStatus.last_heartbeat_from && 
                clusterStatus.last_heartbeat_from !== clusterStatus.leader_node_id) {
                
                // In a more complete implementation, we'd track all nodes in the cluster
                // For now, we just log when we see different heartbeat sources
                this.app.log.debug(`Node ${clusterStatus.last_heartbeat_from} sent heartbeat for project ${projectId}`)
            }
        } catch (error) {
            this.app.log.error(`Error checking heartbeats for project ${projectId}:`, error)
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
     * Stops heartbeat monitoring for a project
     */
    stopHeartbeatMonitoring(projectId) {
        if (this.monitoringTimers.has(projectId)) {
            clearInterval(this.monitoringTimers.get(projectId))
            this.monitoringTimers.delete(projectId)
            this.app.log.info(`Heartbeat monitoring stopped for project ${projectId}`)
        }
    }

    /**
     * Gets the heartbeat status for all nodes in a project
     */
    async getHeartbeatStatus(projectId) {
        try {
            const clusterStatus = await this.db.models.ProjectClusterStatus.findOne({
                where: { project_id: projectId }
            })

            if (!clusterStatus) {
                return {
                    project_id: projectId,
                    nodes: [],
                    leader_status: null
                }
            }

            const leaderTimeout = clusterStatus.cluster_config?.leader_timeout || 15000
            const isLeaderAlive = this._isNodeAlive(clusterStatus.heartbeat_timestamp, leaderTimeout)

            // For a basic implementation, we track the leader and the last node to send heartbeat
            const nodes = []
            
            if (clusterStatus.leader_node_id) {
                nodes.push({
                    id: clusterStatus.leader_node_id,
                    type: 'leader',
                    last_heartbeat: clusterStatus.heartbeat_timestamp,
                    is_alive: isLeaderAlive
                })
            }

            if (clusterStatus.last_heartbeat_from && 
                clusterStatus.last_heartbeat_from !== clusterStatus.leader_node_id) {
                // Check if this node is alive based on the time since its last heartbeat
                const lastContactTime = clusterStatus.heartbeat_timestamp // This tracks the last activity time
                const nodeIsAlive = this._isNodeAlive(lastContactTime, leaderTimeout)
                
                nodes.push({
                    id: clusterStatus.last_heartbeat_from,
                    type: 'member',
                    last_heartbeat: lastContactTime,
                    is_alive: nodeIsAlive
                })
            }

            return {
                project_id: projectId,
                nodes: nodes,
                leader_status: {
                    id: clusterStatus.leader_node_id,
                    is_alive: isLeaderAlive,
                    started_at: clusterStatus.leader_node_started_at
                }
            }
        } catch (error) {
            this.app.log.error(`Error getting heartbeat status for project ${projectId}:`, error)
            throw error
        }
    }

    /**
     * Gracefully shuts down all heartbeat services
     */
    shutdown() {
        // Stop all heartbeat timers
        for (const [projectId, timer] of this.heartbeatTimers) {
            clearInterval(timer)
        }
        this.heartbeatTimers.clear()

        // Stop all monitoring timers
        for (const [projectId, timer] of this.monitoringTimers) {
            clearInterval(timer)
        }
        this.monitoringTimers.clear()
    }
}

module.exports = HeartbeatService
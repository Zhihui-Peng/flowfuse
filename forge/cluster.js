/**
 * Cluster Service Plugin for Fastify
 *
 * Registers the cluster service with the Fastify server instance
 */

const fp = require('fastify-plugin')
const ClusterService = require('./services/ClusterService')

/**
 * Fastify plugin to register cluster service
 */
module.exports = fp(async function (app, opts) {
    // Initialize the cluster service with the app instance
    const clusterService = new ClusterService(app)

    // Add the cluster service to the app instance
    app.clusterService = clusterService

    // Add convenience methods for accessing cluster status
    app.decorate('getClusterStatus', async (projectId) => {
        return await clusterService.getClusterStatus(projectId)
    })

    app.decorate('acquireLeadership', async (projectId, nodeId, options) => {
        return await clusterService.acquireLeadership(projectId, nodeId, options)
    })

    app.decorate('sendClusterHeartbeat', async (projectId, nodeId) => {
        return await clusterService.sendHeartbeat(projectId, nodeId)
    })

    app.decorate('releaseLeadership', async (projectId, nodeId) => {
        return await clusterService.releaseLeadership(projectId, nodeId)
    })

    // Add new methods for Story 1.2 functionality
    app.decorate('startClusterHeartbeat', async (projectId, nodeId, options) => {
        return await clusterService.startHeartbeat(projectId, nodeId, options)
    })

    app.decorate('stopClusterHeartbeat', async (projectId) => {
        return await clusterService.stopHeartbeat(projectId)
    })

    app.decorate('startFailoverMonitoring', async (projectId, nodeId, options) => {
        return await clusterService.startFailoverMonitoring(projectId, nodeId, options)
    })

    app.decorate('initiateFailover', async (projectId, nodeId, options) => {
        return await clusterService.initiateFailover(projectId, nodeId, options)
    })

    app.decorate('getHeartbeatStatus', async (projectId) => {
        return await clusterService.getHeartbeatStatus(projectId)
    })

    app.decorate('getFailoverStatus', async (projectId) => {
        return await clusterService.getFailoverStatus(projectId)
    })

    app.decorate('startHeartbeatMonitoring', async (projectId, options) => {
        return await clusterService.startHeartbeatMonitoring(projectId, options)
    })

    app.decorate('stopHeartbeatMonitoring', async (projectId) => {
        return await clusterService.stopHeartbeatMonitoring(projectId)
    })

    app.decorate('getClusterNodes', async (projectId) => {
        return await clusterService.getClusterNodes(projectId)
    })

    app.decorate('isLeader', async (projectId, nodeId) => {
        return await clusterService.isLeader(projectId, nodeId)
    })

    app.log.info('Cluster Service loaded')
}, { name: 'app.clusterService' })
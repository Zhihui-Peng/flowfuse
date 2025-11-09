/**
 * API routes for cluster status
 */

module.exports = async function (app) {
    // Get cluster status for a project
    app.get('/api/v1/projects/:id/cluster-status', {
        preHandler: app.needsPermission('project:read')
    }, async (request, reply) => {
        const project = request.project

        try {
            // Use cluster service to get cluster status
            const clusterStatus = await app.getClusterStatus(project.id)
            
            reply.send(clusterStatus)
        } catch (err) {
            app.log.error(`Error getting cluster status for project ${project.id}:`, err)
            reply.code(500).send({ error: 'Failed to get cluster status' })
        }
    })

    // Get all cluster nodes for a project
    app.get('/api/v1/projects/:id/cluster-nodes', {
        preHandler: app.needsPermission('project:read')
    }, async (request, reply) => {
        const project = request.project

        try {
            // Use cluster service to get cluster nodes
            const clusterNodes = await app.getClusterNodes(project.id)
            
            reply.send({ 
                project_id: project.id,
                nodes: clusterNodes 
            })
        } catch (err) {
            app.log.error(`Error getting cluster nodes for project ${project.id}:`, err)
            reply.code(500).send({ error: 'Failed to get cluster nodes' })
        }
    })

    // Force acquire leadership for a project (for testing purposes)
    app.post('/api/v1/projects/:id/acquire-leadership', {
        preHandler: app.needsPermission('project:write')
    }, async (request, reply) => {
        const project = request.project
        const nodeId = request.body.nodeId || app.config.id || 'default-node'

        try {
            const acquired = await app.acquireLeadership(project.id, nodeId, { force: true })
            
            reply.send({ 
                success: acquired,
                node_id: nodeId,
                project_id: project.id
            })
        } catch (err) {
            app.log.error(`Error acquiring leadership for project ${project.id}:`, err)
            reply.code(500).send({ error: 'Failed to acquire leadership' })
        }
    })

    // Release leadership for a project (for testing purposes)
    app.post('/api/v1/projects/:id/release-leadership', {
        preHandler: app.needsPermission('project:write')
    }, async (request, reply) => {
        const project = request.project
        const nodeId = request.body.nodeId || app.config.id || 'default-node'

        try {
            const released = await app.releaseLeadership(project.id, nodeId)
            
            reply.send({ 
                success: released,
                node_id: nodeId,
                project_id: project.id
            })
        } catch (err) {
            app.log.error(`Error releasing leadership for project ${project.id}:`, err)
            reply.code(500).send({ error: 'Failed to release leadership' })
        }
    })
}
/**
 * Migration to create project_cluster_status table
 */
const { DataTypes } = require('sequelize')

module.exports = {
    /**
     * @param { import("sequelize").QueryInterface } queryInterface
     * @param { import("sequelize").Sequelize } Sequelize
     * @returns
     */
    up: async function (queryInterface, Sequelize) {
        // Create the project_cluster_status table
        await queryInterface.createTable('project_cluster_status', {
            id: {
                allowNull: false,
                autoIncrement: true,
                primaryKey: true,
                type: DataTypes.BIGINT
            },
            project_id: {
                type: DataTypes.UUID,
                allowNull: false,
                references: {
                    model: 'Projects',
                    key: 'id'
                },
                onDelete: 'CASCADE',
                onUpdate: 'CASCADE',
                unique: true
            },
            leader_node_id: {
                type: DataTypes.STRING,
                allowNull: true, // NULL if no leader is selected
                comment: 'ID of the current leader node'
            },
            leader_node_started_at: {
                type: DataTypes.DATE,
                allowNull: true,
                comment: 'Timestamp when the current leader started'
            },
            heartbeat_timestamp: {
                type: DataTypes.DATE,
                allowNull: true,
                comment: 'Timestamp of the last heartbeat from the leader'
            },
            cluster_config: {
                type: DataTypes.JSON,
                allowNull: true,
                comment: 'JSON configuration for cluster behavior'
            },
            last_heartbeat_from: {
                type: DataTypes.STRING,
                allowNull: true,
                comment: 'Node ID that sent the last heartbeat'
            },
            createdAt: {
                allowNull: false,
                type: DataTypes.DATE
            },
            updatedAt: {
                allowNull: false,
                type: DataTypes.DATE
            }
        })

        // Create indexes
        await queryInterface.addIndex('project_cluster_status', ['project_id'], {
            name: 'project_cluster_status_project_id_unique',
            unique: true
        })
        
        await queryInterface.addIndex('project_cluster_status', ['leader_node_id'], {
            name: 'project_cluster_status_leader_node_id_index'
        })
        
        await queryInterface.addIndex('project_cluster_status', ['heartbeat_timestamp'], {
            name: 'project_cluster_status_heartbeat_timestamp_index'
        })
    },
    /**
     * @param { import("sequelize").QueryInterface } queryInterface
     * @param { import("sequelize").Sequelize } Sequelize
     * @returns
     */
    down: async function (queryInterface, Sequelize) {
        // Drop indexes first
        await queryInterface.removeIndex('project_cluster_status', 'project_cluster_status_project_id_unique')
        await queryInterface.removeIndex('project_cluster_status', 'project_cluster_status_leader_node_id_index')
        await queryInterface.removeIndex('project_cluster_status', 'project_cluster_status_heartbeat_timestamp_index')
        
        // Drop the table
        await queryInterface.dropTable('project_cluster_status')
    }
}
import pool from '../config/db.js';

/**
 * This script adds approval level tracking to the leave_applications table
 * to support multi-level approval workflow
 */

const addApprovalLevels = async () => {
    const connection = await pool.getConnection();

    try {
        console.log('🚀 Adding approval level columns to leave_applications table...');

        // Add new columns for multi-level approval
        await connection.query(`
            ALTER TABLE leave_applications
            ADD COLUMN IF NOT EXISTS approval_level INT DEFAULT 1 COMMENT '1=First Approval, 2=Second Approval',
            ADD COLUMN IF NOT EXISTS first_approver_id INT DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS first_approved_at TIMESTAMP NULL DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS first_approver_comments TEXT,
            ADD COLUMN IF NOT EXISTS second_approver_id INT DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS second_approved_at TIMESTAMP NULL DEFAULT NULL,
            ADD COLUMN IF NOT EXISTS second_approver_comments TEXT,
            ADD COLUMN IF NOT EXISTS current_approval_level INT DEFAULT 1 COMMENT 'Current level waiting for approval',
            ADD INDEX idx_approval_level (approval_level),
            ADD INDEX idx_current_approval_level (current_approval_level)
        `);

        console.log('✅ Approval level columns added successfully!');

        // Update existing pending leaves to have current_approval_level = 1
        await connection.query(`
            UPDATE leave_applications 
            SET current_approval_level = 1 
            WHERE status = 'pending' AND current_approval_level IS NULL
        `);

        console.log('✅ Updated existing pending leaves');

    } catch (error) {
        console.error('❌ Error:', error.message);
        throw error;
    } finally {
        connection.release();
        await pool.end();
    }
};

addApprovalLevels();

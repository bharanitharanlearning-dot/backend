import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
dotenv.config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrms_restored'
});

async function addColumns() {
    try {
        console.log('Adding multi-level approval columns...');

        const query = `
            ALTER TABLE leave_applications
            ADD COLUMN current_approval_level INT DEFAULT 1,
            ADD COLUMN first_approver_id INT NULL,
            ADD COLUMN first_approved_at DATETIME NULL,
            ADD COLUMN first_approver_comments TEXT NULL,
            ADD COLUMN second_approver_id INT NULL,
            ADD COLUMN second_approved_at DATETIME NULL,
            ADD COLUMN second_approver_comments TEXT NULL,
            ADD CONSTRAINT fk_first_approver FOREIGN KEY (first_approver_id) REFERENCES employees(id),
            ADD CONSTRAINT fk_second_approver FOREIGN KEY (second_approver_id) REFERENCES employees(id)
        `;

        // Note: IF NOT EXISTS is not supported for ADD COLUMN in standard MySQL single statement easily unless using procedure or MariaDB 10+ modifiers.
        // Assuming columns don't exist based on check.
        // If constraint names exist, might fail. 
        // I'll try catching error.

        await pool.query(query);
        console.log('Columns added successfully.');

    } catch (err) {
        if (err.code === 'ER_DUP_FIELDNAME') {
            console.log('Columns already exist.');
        } else {
            console.error('Error:', err);
        }
    } finally {
        pool.end();
    }
}
addColumns();

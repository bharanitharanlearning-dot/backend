import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrms_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

async function addDateColumnsToAnnouncements() {
    try {
        console.log('Adding start_date and end_date to announcements table...');

        // Check if columns exist
        const [columns] = await pool.query("SHOW COLUMNS FROM announcements LIKE 'start_date'");

        if (columns.length === 0) {
            await pool.query("ALTER TABLE announcements ADD COLUMN start_date DATE DEFAULT NULL");
            await pool.query("ALTER TABLE announcements ADD COLUMN end_date DATE DEFAULT NULL");
            console.log('✅ Added start_date and end_date columns');
        } else {
            console.log('ℹ️ Columns already exist');
        }

    } catch (error) {
        console.error('❌ Error updating table:', error);
    } finally {
        await pool.end();
    }
}

addDateColumnsToAnnouncements();

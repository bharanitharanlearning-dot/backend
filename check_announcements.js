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

async function checkAnnouncements() {
    try {
        console.log('=== CHECKING ANNOUNCEMENTS ===\n');

        // Get all announcements
        const [announcements] = await pool.query(`
            SELECT a.*, u.name as sender_name 
            FROM announcements a
            LEFT JOIN users u ON a.created_by = u.id
            ORDER BY a.created_at DESC
            LIMIT 5
        `);

        console.log(`Found ${announcements.length} announcements:\n`);

        for (const ann of announcements) {
            console.log(`📢 Announcement #${ann.id}`);
            console.log(`   Subject: ${ann.subject}`);
            console.log(`   From: ${ann.sender_name} (ID: ${ann.created_by})`);
            console.log(`   Created: ${ann.created_at}`);

            // Get recipients for this announcement
            const [recipients] = await pool.query(`
                SELECT ar.*, u.name, u.email
                FROM announcement_recipients ar
                JOIN users u ON ar.user_id = u.id
                WHERE ar.announcement_id = ?
            `, [ann.id]);

            console.log(`   Recipients: ${recipients.length}`);
            recipients.forEach(r => {
                console.log(`      - ${r.name} (${r.email}) ${r.is_read ? '✓ Read' : '○ Unread'}`);
            });
            console.log('');
        }

        // Check all users
        console.log('\n=== ALL USERS IN SYSTEM ===');
        const [allUsers] = await pool.query('SELECT id, name, email FROM users');
        console.log(`Total users: ${allUsers.length}`);
        allUsers.forEach(u => {
            console.log(`  - ${u.name} (${u.email}) [ID: ${u.id}]`);
        });

    } catch (error) {
        console.error('Error:', error);
    } finally {
        await pool.end();
    }
}

checkAnnouncements();

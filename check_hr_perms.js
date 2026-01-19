
import pool from './config/db.js';

async function check() {
    try {
        const [roles] = await pool.query("SELECT * FROM roles WHERE role_name = 'hr'");
        if (roles.length === 0) {
            console.log("HR Role not found");
            process.exit();
        }
        const hrId = roles[0].id;
        console.log(`HR Role ID: ${hrId}`);

        const [perms] = await pool.query(`
            SELECT p.id, p.module_name, p.permission_name 
            FROM permissions p
            JOIN role_permissions rp ON p.id = rp.permission_id
            WHERE rp.role_id = ?
        `, [hrId]);

        console.log("Current HR Permissions:", perms.filter(p => p.module_name === 'announcements'));

        const [existing] = await pool.query("SELECT * FROM permissions WHERE module_name = 'announcements'");
        console.log("Available Announcement Definitions:", existing);

    } catch (e) {
        console.error(e);
    }
    process.exit();
}
check();

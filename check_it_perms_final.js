import pool from './config/db.js';

async function checkITPermissions() {
    try {
        // 1. Check IT Operation role
        const [itRole] = await pool.query(`
            SELECT id, role_name FROM roles WHERE role_name = 'it_operation'
        `);

        console.log('=== IT Operation Role ===');
        if (itRole.length === 0) {
            console.log('❌ IT Operation role not found!');
        } else {
            console.log(`✅ Role ID: ${itRole[0].id}, Name: ${itRole[0].role_name}`);

            // 2. Check permissions for this role
            const [perms] = await pool.query(`
                SELECT rp.*, m.module_name, p.permission_name
                FROM role_permissions rp
                LEFT JOIN modules m ON rp.module_id = m.id
                LEFT JOIN permissions p ON rp.permission_id = p.id
                WHERE rp.role_id = ?
            `, [itRole[0].id]);

            console.log('\n=== Permissions for IT Operation ===');
            if (perms.length === 0) {
                console.log('❌ No permissions found!');
            } else {
                console.log(`✅ Found ${perms.length} permissions:`);
                perms.forEach(perm => {
                    console.log(`   - Module: ${perm.module_name || 'NULL'}, Permission: ${perm.permission_name || 'NULL'}`);
                    console.log(`     (role_id: ${perm.role_id}, module_id: ${perm.module_id}, permission_id: ${perm.permission_id})`);
                });
            }
        }

        // 3. Check all role_permissions
        const [allPerms] = await pool.query(`
            SELECT COUNT(*) as count FROM role_permissions
        `);
        console.log(`\n=== Total role_permissions in DB: ${allPerms[0].count} ===`);

        // 4. Check sample
        const [sample] = await pool.query(`
            SELECT * FROM role_permissions LIMIT 5
        `);
        console.log('\nSample role_permissions:');
        console.log(sample);

        process.exit(0);
    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error);
        process.exit(1);
    }
}

checkITPermissions();

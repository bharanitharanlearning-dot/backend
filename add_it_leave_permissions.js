import pool from './config/db.js';

async function addLeavePermissionsForITOperation() {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        // 1. Get IT Operation role ID
        const [itRole] = await connection.query(`
            SELECT id, role_name FROM roles WHERE role_name = 'it_operation'
        `);

        if (itRole.length === 0) {
            console.log('❌ IT Operation role not found!');
            await connection.rollback();
            process.exit(1);
        }

        const roleId = itRole[0].id;
        console.log(`✅ Found IT Operation role (ID: ${roleId})`);

        // 2. Get Leave Management module ID
        const [leaveModule] = await connection.query(`
            SELECT id, module_name FROM modules WHERE module_name = 'leaves'
        `);

        if (leaveModule.length === 0) {
            console.log('❌ Leaves module not found!');
            await connection.rollback();
            process.exit(1);
        }

        const moduleId = leaveModule[0].id;
        console.log(`✅ Found Leaves module (ID: ${moduleId})`);

        // 3. Get permission IDs for leaves module
        const [permissions] = await connection.query(`
            SELECT id, permission_name
            FROM permissions
            WHERE module_id = ?
        `, [moduleId]);

        console.log('\n=== Available Leave Permissions ===');
        permissions.forEach(perm => {
            console.log(`  ${perm.id}. ${perm.permission_name}`);
        });

        // 4. Add permissions for IT Operation role
        // IT Operation should be able to: view and create (apply) leaves
        const permissionsToAdd = permissions.filter(p =>
            p.permission_name.includes('view') ||
            p.permission_name.includes('create') ||
            p.permission_name.includes('apply')
        );

        console.log('\n=== Adding Permissions ===');
        for (const perm of permissionsToAdd) {
            // Check if already exists
            const [existing] = await connection.query(`
                SELECT id FROM role_permissions
                WHERE role_id = ? AND permission_id = ?
            `, [roleId, perm.id]);

            if (existing.length > 0) {
                console.log(`  ⚠️  Permission "${perm.permission_name}" already exists`);
            } else {
                await connection.query(`
                    INSERT INTO role_permissions (role_id, permission_id)
                    VALUES (?, ?)
                `, [roleId, perm.id]);
                console.log(`  ✅ Added: ${perm.permission_name}`);
            }
        }

        // 5. Verify permissions
        const [finalPerms] = await connection.query(`
            SELECT p.permission_name, m.module_name
            FROM role_permissions rp
            JOIN permissions p ON rp.permission_id = p.id
            JOIN modules m ON p.module_id = m.id
            WHERE rp.role_id = ? AND m.module_name = 'leaves'
        `, [roleId]);

        console.log('\n=== IT Operation Leave Permissions (Final) ===');
        if (finalPerms.length === 0) {
            console.log('  ⚠️  No permissions found!');
        } else {
            finalPerms.forEach(perm => {
                console.log(`  ✅ ${perm.permission_name}`);
            });
        }

        await connection.commit();

        console.log('\n✅ SUCCESS! IT Operation role now has Leave Management permissions.');
        console.log('   They can now view and apply for leaves.');

        process.exit(0);
    } catch (error) {
        await connection.rollback();
        console.error('❌ Error:', error.message);
        console.error(error);
        process.exit(1);
    } finally {
        connection.release();
    }
}

addLeavePermissionsForITOperation();

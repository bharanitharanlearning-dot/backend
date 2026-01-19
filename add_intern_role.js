import pool from './config/db.js';

/**
 * Simple script to add Intern role
 */

const addInternRole = async () => {
    const connection = await pool.getConnection();

    try {
        console.log('🚀 Adding Intern role...\n');

        await connection.beginTransaction();

        // Check if Intern role already exists
        const [existingRole] = await connection.query(
            `SELECT id FROM roles WHERE role_name = 'Intern'`
        );

        let internRoleId;

        if (existingRole.length > 0) {
            console.log('✓ Intern role already exists');
            console.log(`   Role ID: ${existingRole[0].id}`);
            internRoleId = existingRole[0].id;
        } else {
            // Insert Intern role
            const [result] = await connection.query(
                `INSERT INTO roles (role_name, description)
                 VALUES ('Intern', 'Intern - Training period employee')`
            );
            console.log('✅ Intern role added successfully!');
            console.log(`   Role ID: ${result.insertId}`);
            internRoleId = result.insertId;
        }

        // Check the structure of role_permissions table
        const [tableStructure] = await connection.query(
            `DESCRIBE role_permissions`
        );

        console.log('\n📋 role_permissions table structure:');
        tableStructure.forEach(col => {
            console.log(`   ${col.Field} (${col.Type})`);
        });

        // Check existing permissions for Employee role to understand the pattern
        const [employeeRole] = await connection.query(
            `SELECT id FROM roles WHERE role_name = 'Employee' LIMIT 1`
        );

        if (employeeRole.length > 0) {
            const [employeePerms] = await connection.query(
                `SELECT * FROM role_permissions WHERE role_id = ? LIMIT 5`,
                [employeeRole[0].id]
            );

            console.log('\n📝 Sample Employee permissions:');
            employeePerms.forEach(perm => {
                console.log(`   ${JSON.stringify(perm)}`);
            });

            // Copy Employee permissions to Intern
            console.log('\n📋 Copying Employee permissions to Intern...');

            // Delete existing Intern permissions if any
            await connection.query(
                `DELETE FROM role_permissions WHERE role_id = ?`,
                [internRoleId]
            );

            // Copy all Employee permissions to Intern
            await connection.query(
                `INSERT INTO role_permissions (role_id, module_id, permission_id)
                 SELECT ?, module_id, permission_id
                 FROM role_permissions
                 WHERE role_id = ?`,
                [internRoleId, employeeRole[0].id]
            );

            console.log('✅ Permissions copied successfully!');
        }

        await connection.commit();

        console.log('\n✅ Intern role setup completed!');
        console.log('   • Role: Intern');
        console.log('   • Permissions: Same as Employee role');

    } catch (error) {
        await connection.rollback();
        console.error('❌ Error:', error.message);
        console.error(error);
    } finally {
        connection.release();
        await pool.end();
    }
};

addInternRole();

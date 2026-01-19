import mysql from 'mysql2/promise';

async function checkEmployeeDetails() {
    const connection = await mysql.createConnection({
        host: 'localhost',
        user: 'root',
        password: '',
        database: 'hrms_restored'
    });

    try {
        console.log('Checking Employee SAG2101 details...\n');

        // Get employee details
        const [employee] = await connection.query(`
            SELECT 
                e.id as employee_id,
                e.employee_id as emp_code,
                e.user_id,
                u.name,
                u.email,
                r.role_name,
                e.is_active,
                e.department_id,
                e.reporting_manager_id
            FROM employees e
            JOIN users u ON e.user_id = u.id
            JOIN roles r ON u.role_id = r.id
            WHERE e.employee_id = 'SAG2101'
        `);

        if (employee.length === 0) {
            console.log('❌ Employee SAG2101 not found!');
            return;
        }

        const emp = employee[0];
        console.log('📋 Employee Details:');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`Employee Code: ${emp.emp_code}`);
        console.log(`Name: ${emp.name}`);
        console.log(`Email: ${emp.email}`);
        console.log(`Role: ${emp.role_name}`);
        console.log(`User ID: ${emp.user_id}`);
        console.log(`Employee ID: ${emp.employee_id}`);
        console.log(`Active: ${emp.is_active ? 'Yes' : 'No'}`);
        console.log(`Department ID: ${emp.department_id || 'Not assigned'}`);
        console.log(`Reporting Manager ID: ${emp.reporting_manager_id || 'Not assigned'}`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

        // Check if there are duplicate users with same email
        const [duplicates] = await connection.query(`
            SELECT 
                u.id,
                u.name,
                u.email,
                r.role_name,
                e.employee_id
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            LEFT JOIN employees e ON u.id = e.user_id
            WHERE u.email = ?
        `, [emp.email]);

        if (duplicates.length > 1) {
            console.log('⚠️  DUPLICATE USERS FOUND with same email:');
            console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            duplicates.forEach((dup, index) => {
                console.log(`\n${index + 1}. User ID: ${dup.id}`);
                console.log(`   Name: ${dup.name}`);
                console.log(`   Email: ${dup.email}`);
                console.log(`   Role: ${dup.role_name}`);
                console.log(`   Employee Code: ${dup.employee_id || 'N/A'}`);
            });
            console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
            console.log('🔍 ISSUE: Same email has multiple user accounts!');
            console.log('This causes confusion - one login shows different dashboards.\n');
        } else {
            console.log('✅ No duplicate users found.\n');
        }

        // Check attendance records
        const [attendance] = await connection.query(`
            SELECT COUNT(*) as count
            FROM attendance
            WHERE employee_id = ?
        `, [emp.employee_id]);

        console.log(`📊 Attendance Records: ${attendance[0].count} records found\n`);

        // Check role permissions
        const [permissions] = await connection.query(`
            SELECT p.permission_name, m.module_name
            FROM role_permissions rp
            JOIN permissions p ON rp.permission_id = p.id
            JOIN modules m ON p.module_id = m.id
            JOIN users u ON u.role_id = rp.role_id
            WHERE u.id = ?
        `, [emp.user_id]);

        if (permissions.length > 0) {
            console.log('🔐 Permissions for this user:');
            console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            permissions.forEach(perm => {
                console.log(`  ✓ ${perm.module_name}.${perm.permission_name}`);
            });
            console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
        } else {
            console.log('ℹ️  No specific permissions found (using role-based access)\n');
        }

    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error);
    } finally {
        await connection.end();
    }
}

checkEmployeeDetails();

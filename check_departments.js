import pool from './config/db.js';

const checkDepartments = async () => {
    try {
        const [departments] = await pool.query('SELECT * FROM departments');
        console.log('Current Departments:');
        departments.forEach(d => console.log(`ID: ${d.id}, Name: ${d.department_name}`));
        process.exit(0);
    } catch (error) {
        console.error(error);
        process.exit(1);
    }
};

checkDepartments();

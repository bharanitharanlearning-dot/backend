import pool from './config/db.js';

const add2026Holidays = async () => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        console.log('📅 Adding 2026 Holidays to Database...\n');

        // Holiday data based on the uploaded PDF
        const holidays = [
            {
                name: 'New Year',
                date: '2026-01-01',
                is_mandatory: 0,
                description: 'New Year celebration - Thursday'
            },
            {
                name: 'Pongal',
                date: '2026-01-15',
                is_mandatory: 0,
                description: 'Tamil harvest festival - Thursday'
            },
            {
                name: 'Republic Day',
                date: '2026-01-26',
                is_mandatory: 1,
                description: 'Republic Day - Monday - Mandatory Leave'
            },
            {
                name: 'Tamil New Year',
                date: '2026-04-14',
                is_mandatory: 0,
                description: 'Tamil New Year celebration - Tuesday'
            },
            {
                name: 'May Day',
                date: '2026-05-01',
                is_mandatory: 1,
                description: 'Labour Day - Friday - Mandatory Leave'
            },
            {
                name: 'Independence Day',
                date: '2026-08-15',
                is_mandatory: 1,
                description: 'Independence Day - Saturday - Mandatory Leave'
            },
            {
                name: 'Milad-un-Nabi',
                date: '2026-08-26',
                is_mandatory: 0,
                description: 'Prophet Muhammad Birthday - Wednesday'
            },
            {
                name: 'Vinayakar Chaturthi',
                date: '2026-09-14',
                is_mandatory: 0,
                description: 'Ganesh Chaturthi - Monday'
            },
            {
                name: 'Gandhi Jayanthi',
                date: '2026-10-02',
                is_mandatory: 1,
                description: 'Gandhi Jayanthi - Friday - Mandatory Leave'
            },
            {
                name: 'Deepavali',
                date: '2026-11-08',
                is_mandatory: 0,
                description: 'Festival of Lights - Sunday'
            },
            {
                name: 'Christmas',
                date: '2026-12-25',
                is_mandatory: 0,
                description: 'Christmas celebration - Friday'
            }
        ];

        let addedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        for (const holiday of holidays) {
            // Check if holiday already exists for this date
            const [existing] = await connection.query(
                'SELECT * FROM holidays WHERE date = ?',
                [holiday.date]
            );

            if (existing.length > 0) {
                // Update existing holiday
                await connection.query(
                    `UPDATE holidays 
                     SET name = ?, is_mandatory = ?, description = ?, updated_at = NOW()
                     WHERE date = ?`,
                    [holiday.name, holiday.is_mandatory, holiday.description, holiday.date]
                );
                console.log(`✏️  Updated: ${holiday.name} (${holiday.date})`);
                updatedCount++;
            } else {
                // Insert new holiday
                await connection.query(
                    `INSERT INTO holidays (name, date, is_mandatory, description, created_at, updated_at)
                     VALUES (?, ?, ?, ?, NOW(), NOW())`,
                    [holiday.name, holiday.date, holiday.is_mandatory, holiday.description]
                );
                console.log(`✅ Added: ${holiday.name} (${holiday.date})${holiday.is_mandatory ? ' - MANDATORY' : ''}`);
                addedCount++;
            }
        }

        await connection.commit();

        console.log('\n📊 Summary:');
        console.log(`   ✅ Added: ${addedCount} holidays`);
        console.log(`   ✏️  Updated: ${updatedCount} holidays`);
        console.log(`   📝 Total: ${holidays.length} holidays processed`);

        // Show all 2026 holidays
        console.log('\n📅 All 2026 Holidays:');
        const [allHolidays] = await connection.query(
            'SELECT * FROM holidays WHERE YEAR(date) = 2026 ORDER BY date'
        );

        allHolidays.forEach(h => {
            const mandatory = h.is_mandatory ? '🔴 MANDATORY' : '⚪ Optional';
            console.log(`   ${h.date} - ${h.name} ${mandatory}`);
        });

        process.exit(0);
    } catch (error) {
        await connection.rollback();
        console.error('❌ Error:', error);
        process.exit(1);
    } finally {
        connection.release();
    }
};

add2026Holidays();

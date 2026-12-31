'use strict';
/**
 * words_ru.js - where the car says it in plainer Russian than fault_table.js, which is the receiver's file byte for byte:
 * the names of a few units, and the clause that some of its sentences end with. tools/faults_app_check.js checks that each
 * of them still finds something in the table.
 */
const UNITS = Object.freeze({ 16: 'Связь между блоками', 94: 'Рычаг коробки передач', 96: 'Приборы', 99: 'Экран iDrive' });
const FALSE_RECORD = /BMW описывала (и )?ложные записи из-за программы/;

/** The table's sentence as the car says it. */
const say = (s) => s.replace(FALSE_RECORD, 'BMW: бывает и ложная запись');

module.exports = { UNITS, FALSE_RECORD, say };

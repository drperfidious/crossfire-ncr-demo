
/*
    author:      Randy Duquette
    date:        2026-10-18
    title:       statsHelper.js
    description: Utility for computing NCR statistics (total, active, overdue, resolved)
*/

import { NCRStage } from '../models/NCRStage.js';

// Calculate and return the statistics for the given NCRs
export function getStats(ncrs) {

    const totalNCRs = ncrs.length;

    // Resolved are defined as CurrentStage CLOSED
    const resolvedNCRs = ncrs.filter(ncr => ncr.CurrentStage === NCRStage.CLOSED).length;
    // Overdue is NOT closed, past due date
    const overdueNCRs = ncrs.filter(isOverdue).length;

    return {
        totalNCRs,
        activeNCRs: totalNCRs - resolvedNCRs,
        resolvedNCRs,
        overdueNCRs
    };
}

// Check if a due date is past due
export function isOverdue(ncr) {

    const stage = ncr?.CurrentStage ?? ncr?.currentStage;

    // If not closed and no due date, not overdue
    if (stage === NCRStage.CLOSED || !ncr?.dueDate) {
        return false;
    }

    // Convert the due date string to a Date object for comparison
    const dueDate = new Date(`${ncr.dueDate}T00:00:00`);

    // If the due date is invalid, treat it as not overdue
    if (Number.isNaN(dueDate.getTime())) {
        return false;
    }

    // Compare the due date with today's date (ignoring time)
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Return true or false based on whether the due date is before today
    return dueDate < today;
}
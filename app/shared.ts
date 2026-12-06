export interface User { id: string; email: string }
export interface Credentials { email: string; password: string }
export interface AuthResponse { user: User }
export interface WeeklyRecurrence { frequency: 'weekly'; weekdays: number[]; until: string }
export interface EventInput { recurrence?: WeeklyRecurrence; reminderAt?: string | null; title: string; start: string; end: string; allDay?: boolean; hidden?: boolean; confirmOverlap?: boolean; confirmationToken?: string }
export interface PlannerEvent extends EventInput { id: string; hidden: boolean; seriesId?: string }
export interface TaskInput { reminderAt?: string | null; title: string; start: string | null; end: string | null; completed?: boolean; confirmOverlap?: boolean; confirmationToken?: string }
export interface TaskPatch extends Partial<TaskInput> {}
export interface TaskDeferWeekInput { weekStart: string; taskIds: string[]; confirmOverlap?: boolean; confirmationToken?: string }
export interface PlannerTask extends TaskInput { id: string; completed: boolean }
export interface ApiError { error: string; conflicts?: (PlannerEvent | PlannerTask)[]; confirmationToken?: string }

export interface ExpenseInput { amount: string; category: string; date: string }
export interface PlannerExpense extends ExpenseInput { id: string }

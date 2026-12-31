import { DashboardLayout } from "@/components/layouts/DashboardLayout";
import { requireRole } from "@/lib/auth/requireRole";

const adminSidebarItems = [
  { label: "Dashboard", href: "/admin/dashboard" },
  {
    label: "Sales & Counselling",
    href: "/admin/counselling",
    children: [
      { label: "Counselling", href: "/admin/counselling" },
      { label: "College Visits", href: "/admin/college-visits" },
    ],
  },
  {
    label: "Students & Academics",
    href: "/admin/students/directory",
    children: [
      {
        label: "Student Management",
        href: "/admin/students/directory",
        children: [
          { label: "Student Directory", href: "/admin/students/directory" },
          { label: "Bulk Import Students", href: "/admin/students/bulk-import" },
          { label: "Mentor Allocation", href: "/admin/students/mentor-allocation" },
          { label: "Mentor Capacity", href: "/admin/students/mentor-capacity" },
          { label: "Import & Allocation Reports", href: "/admin/students/reports" },
        ],
      },
      { label: "Student Master", href: "/admin/student-master" },
      {
        label: "Academic Management",
        href: "/admin/academic/overview",
        children: [
          { label: "Academic Overview", href: "/admin/academic/overview" },
          { label: "Departments & Courses", href: "/admin/academic/departments-courses" },
          { label: "LMS Catalog", href: "/admin/academic/catalog" },
          { label: "Mentor Allocation", href: "/admin/academic/mentor-allocation" },
          { label: "Test Monitoring", href: "/admin/academic/tests" },
          { label: "Calendar & Reports", href: "/admin/academic/reports" },
          { label: "Student Query Monitoring", href: "/admin/academic/queries" },
        ],
      },
    ],
  },
  {
    label: "Projects & Operations",
    href: "/admin/project-master",
    children: [
      { label: "Project Master", href: "/admin/project-master" },
      { label: "Task Assignment", href: "/admin/task-assignment" },
      { label: "Freelance Management", href: "/admin/freelancers" },
    ],
  },
  {
    label: "People & HR",
    href: "/admin/attendance",
    children: [
      { label: "Attendance System", href: "/admin/attendance" },
      {
        label: "HR, Attendance & Payroll",
        href: "/admin/hr-payroll/attendance-review",
        children: [
          { label: "Attendance Review", href: "/admin/hr-payroll/attendance-review" },
          { label: "Attendance Policies", href: "/admin/hr-payroll/attendance-policies" },
          { label: "Leave Management", href: "/admin/hr-payroll/leave-management" },
          { label: "Holiday Calendar", href: "/admin/hr-payroll/holidays" },
          { label: "Salary Structures", href: "/admin/hr-payroll/salary-structures" },
          { label: "Payroll Settings", href: "/admin/hr-payroll/payroll-settings" },
          { label: "Salary Adjustments", href: "/admin/hr-payroll/salary-adjustments" },
          { label: "Monthly Payroll", href: "/admin/hr-payroll/monthly-payroll" },
          { label: "Payslips", href: "/admin/hr-payroll/payslips" },
          { label: "Salary Queries", href: "/admin/hr-payroll/salary-queries" },
          { label: "Payroll Reports", href: "/admin/hr-payroll/reports" },
        ],
      },
    ],
  },
  {
    label: "Finance",
    href: "/admin/finance",
    children: [
      { label: "Finance & Expenses", href: "/admin/finance" },
      { label: "Reimbursements", href: "/admin/reimbursements" },
    ],
  },
  { label: "Reminders & Calendar", href: "/admin/reminders" },
  {
    label: "Company Resources",
    href: "/admin/policies",
    children: [
      { label: "Company Policies", href: "/admin/policies" },
      { label: "GURU AI – Knowledge Base", href: "/admin/guru" },
      { label: "GURU AI – Command Centre", href: "/admin/guru/command-center" },
      { label: "Portfolio", href: "/admin/portfolio" },
    ],
  },
  { label: "Reports & Analytics", href: "/admin/reports" },
  {
    label: "Administration",
    href: "/admin/employee-master",
    children: [
      { label: "User Master", href: "/admin/employee-master" },
      { label: "Integrations", href: "/admin/integrations" },
      { label: "Settings", href: "/admin/settings" },
      { label: "Notification Diagnostics", href: "/admin/notification-diagnostics" },
    ],
  },
];

export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { profile, userEmail } = await requireRole(["super_admin", "admin"]);

  return (
    <DashboardLayout
      roleLabel="Admin Panel"
      sidebarItems={adminSidebarItems}
      userName={profile.full_name ?? "Admin User"}
      userEmail={userEmail}
      notificationFallbackHref="/admin/task-assignment"
    >
      {children}
    </DashboardLayout>
  );
}

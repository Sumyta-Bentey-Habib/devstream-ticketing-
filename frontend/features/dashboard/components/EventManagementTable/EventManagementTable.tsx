import { Table } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { DASHBOARD_TEXT } from "@/constants/text";
import type { ManagedEvent } from "@/types/dashboard";
import { formatCurrency } from "@/utils/currency";
import { formatDate } from "@/utils/date";

interface EventManagementTableProps {
  events: ManagedEvent[];
}

function statusTone(status: ManagedEvent["status"]) {
  if (status === "on_sale") return "success" as const;
  if (status === "sold_out") return "warning" as const;
  return "neutral" as const;
}

function statusLabel(status: ManagedEvent["status"]) {
  if (status === "on_sale") return "On sale";
  if (status === "sold_out") return "Sold out";
  return "Draft";
}

export function EventManagementTable({ events }: EventManagementTableProps) {
  return (
    <Table
      columns={[
        { key: "title", header: DASHBOARD_TEXT.tableEvent, render: (row) => row.title },
        { key: "date", header: DASHBOARD_TEXT.tableDate, render: (row) => formatDate(row.date) },
        { key: "sold", header: DASHBOARD_TEXT.tableSold, render: (row) => `${row.sold}` },
        { key: "capacity", header: DASHBOARD_TEXT.tableCapacity, render: (row) => `${row.capacity}` },
        { key: "revenue", header: DASHBOARD_TEXT.tableRevenue, render: (row) => formatCurrency(row.revenue, row.currency) },
        { key: "status", header: DASHBOARD_TEXT.tableStatus, render: (row) => <Badge label={statusLabel(row.status)} tone={statusTone(row.status)} /> },
      ]}
      rows={events}
      rowKey={(row) => row.id}
    />
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Target, 
  Users,
  GraduationCap,
  FileBarChart,
  Shield,
} from "lucide-react";

import { useLive } from "./Live";
import { AccountSettings, useProfile } from "./Session";

const menu = [
  {
    name: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    name: "Training",
    href: "/training",
    icon: Target,
  },
  {
    name: "Instructor",
    href: "/instructor",
    icon: GraduationCap,
  },
  {
    name: "Team",
    href: "/team",
    icon: Users,
  },
  {
    name: "AAR Reports",
    href: "/aar",
    icon: FileBarChart,
  },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { role } = useProfile();
  const { view } = useLive();

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-logo">
          <Shield size={22} strokeWidth={2.5} />
        </div>

        <div>
          <h2>COMMAND-X</h2>
          <span>Defence Trainer</span>
        </div>
      </div>

      <div className="nav-label">MAIN MENU</div>

      <nav className="sidebar-nav">
        {menu.map((item) => {
          if (item.href === "/instructor" && role === "TRAINEE") return null;
          const Icon = item.icon;

          const active =
            pathname === item.href ||
            (item.href !== "/dashboard" &&
              pathname.startsWith(item.href));

          return (
            <Link
              key={item.name}
              href={item.href}
              className={`nav-item ${
                active ? "active" : ""
              }`}
            >
              <Icon size={19} />
              <span>{item.name}</span>
            </Link>
          );
        })}
      </nav>

      <div className="sidebar-spacer" />

      <div className="sidebar-status">
        <div className="status-title">
          {view.status === "Online" && <span className="online-dot" />}
          <span role="status" data-connection={view.status}>
            {view.status === "Online" ? "System Online" : view.status}
          </span>
        </div>

        <p>{view.status === "Online" ? "Training environment ready" : "Restoring live updates"}</p>
      </div>

      <AccountSettings />
    </aside>
  );
}

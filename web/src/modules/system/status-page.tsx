import Workspace from "./workspace-page";
import "./status.css";
export default function StatusPage() {
  return (
    <div className="system-status-page">
      <div className="system-status-layout">
        <Workspace system />
      </div>
    </div>
  );
}

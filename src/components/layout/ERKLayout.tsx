
import MobileLayout from "./MobileLayout";
import { Outlet } from "react-router-dom";
import BugReportButton from "../dev/BugReportButton";

export default function ERKLayout()
{
    return <MobileLayout><Outlet /><BugReportButton /></MobileLayout>;
}
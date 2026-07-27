import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default async function ToolsDownPage({
  searchParams,
}: {
  searchParams: Promise<{ failed_tool?: string }>;
}) {
  const params = await searchParams;
  const failedToolUrl = params.failed_tool || "Unknown URL";

  // ============================================================================
  // NOTIFICATION LOGIC (Server-Side)
  // This code runs automatically on your server when the user visits this page.
  // Replace the WEBHOOK_URL with your actual Discord/Telegram webhook.
  // ============================================================================
  
  try {
    const WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || "";
    
    if (WEBHOOK_URL) {
      await fetch(WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: `🚨 **Tool Down Alert** 🚨\nA user just reported that a tool is down.\n**Attempted URL:** ${failedToolUrl}`
        }),
      });
    } else {
      console.log("Tool down reported (No webhook configured):", failedToolUrl);
    }
  } catch (error) {
    console.error("Failed to send tool down notification:", error);
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-screen p-4 text-center bg-background text-foreground">
      <AlertCircle className="w-20 h-20 text-destructive mb-6" />
      <h1 className="text-4xl font-bold mb-4 tracking-tight">Tool is Currently Down</h1>
      <p className="text-muted-foreground mb-8 max-w-lg text-lg">
        We apologize for the inconvenience. The tool you tried to access is currently experiencing issues. 
        Our admin team has been automatically notified and we are working to update it manually.
      </p>
      
      {failedToolUrl !== "Unknown URL" && (
        <div className="bg-muted p-4 rounded-lg mb-8 max-w-full overflow-hidden text-sm text-muted-foreground text-left break-all">
          <strong>Failed URL:</strong> {failedToolUrl}
        </div>
      )}

      <Link href="/">
        <Button size="lg" className="font-semibold">
          Return to Dashboard
        </Button>
      </Link>
    </div>
  );
}

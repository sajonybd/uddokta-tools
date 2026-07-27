"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCcw } from "lucide-react";
import { toast } from "sonner"; // Assuming sonner or similar is used for toasts, if not we'll use a simple alert or standard ui

export function ToolUpdateButton({ toolId }: { toolId: string }) {
  const [loading, setLoading] = useState(false);

  const handleUpdate = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/user/tools/${toolId}/trigger-update`, {
        method: "POST",
      });
      const data = await res.json();

      if (res.ok) {
        alert("Update triggered successfully! Please wait a few moments and refresh.");
      } else {
        alert(data.error || "Failed to trigger update");
      }
    } catch (error) {
      console.error(error);
      alert("Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button 
      variant="outline" 
      size="sm" 
      onClick={handleUpdate} 
      disabled={loading}
      className="w-full mt-2"
    >
      <RefreshCcw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
      {loading ? "Updating..." : "Fix Cookies / Connection"}
    </Button>
  );
}

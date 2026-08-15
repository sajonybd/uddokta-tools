import { NextResponse, NextRequest } from "next/server";
import dbConnect from "@/lib/mongodb";
import User from "@/models/User";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  
  if (!session || (session.user as any).role !== "admin") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const searchQuery = searchParams.get("search") || "";

  await dbConnect();
  
  let query = {};
  if (searchQuery) {
    const isNumeric = /^\d+$/.test(searchQuery);
    const searchRegex = { $regex: searchQuery, $options: "i" };
    
    query = {
      $or: [
        { name: searchRegex },
        { email: searchRegex },
        { phone: searchRegex },
        ...(isNumeric ? [{ customId: parseInt(searchQuery, 10) }] : [])
      ]
    };
  }

  const users = await User.find(query).sort({ createdAt: -1 });
  return NextResponse.json(users);
}

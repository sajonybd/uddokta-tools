"use client";

import { useEffect, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Search } from "lucide-react";
import { UserActions } from "@/components/admin/user-actions";
import { ManageDevicesModal } from "@/components/admin/manage-devices-modal";

interface User {
    _id: string;
    customId: number;
    name: string;
    email: string;
    phone?: string;
    role: string;
    status: string;
    createdAt: string;
    maxDevices: number;
    isLocked?: boolean;
    lockedUntil?: string;
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const fetchUsers = async () => {
      try {
          const url = search ? `/api/admin/users?search=${encodeURIComponent(search)}` : '/api/admin/users';
          const res = await fetch(url);
          if (res.ok) {
              const data = await res.json();
              setUsers(data);
          }
      } catch (error) {
          console.error(error);
      } finally {
          setLoading(false);
      }
  };

  useEffect(() => {
     const delayDebounceFn = setTimeout(() => {
       fetchUsers();
     }, 300);

     return () => clearTimeout(delayDebounceFn);
  }, [search]);

  const handleStatusChange = async (userId: string, newStatus: string) => {
      try {
          const res = await fetch(`/api/admin/users/${userId}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: newStatus })
          });
          if (res.ok) {
              fetchUsers(); // Refresh list
          }
      } catch (error) {
          console.error("Failed to update status", error);
      }
  }

  const handleRoleChange = async (userId: string, newRole: string) => {
      try {
          const res = await fetch(`/api/admin/users/${userId}/role`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ role: newRole })
          });
          if (res.ok) {
              fetchUsers(); // Refresh list
          }
      } catch (error) {
          console.error("Failed to update role", error);
      }
  }

  return (
    <div className="flex-1 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-3xl font-bold tracking-tight">Manage Users</h2>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search by ID, Name, Email, or Phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-8"
        />
      </div>

      <div className="border rounded-lg">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>UID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  <Loader2 className="h-6 w-6 animate-spin mx-auto text-primary" />
                </TableCell>
              </TableRow>
            ) : users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                  No users found.
                </TableCell>
              </TableRow>
            ) : (
              users.map((user) => (
                <TableRow key={user._id}>
                  <TableCell className="font-medium">{user.customId}</TableCell>
                  <TableCell>{user.name}</TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>{user.phone || <span className="text-muted-foreground italic text-xs">N/A</span>}</TableCell>
                  <TableCell>
                      <Badge variant={user.role === 'admin' ? 'destructive' : 'secondary'}>
                          {user.role}
                      </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1 items-start">
                        {user.status === 'active' ? (
                            <Badge variant="default">Active</Badge>
                        ) : (
                            <Badge variant="destructive">Blocked</Badge>
                        )}
                        {user.isLocked && user.lockedUntil && new Date(user.lockedUntil) > new Date() && (
                            <Badge className="bg-orange-500 hover:bg-orange-600 text-xs">Locked</Badge>
                        )}
                    </div>
                  </TableCell>
                  <TableCell>
                       {user.status === 'blocked' ? (
                           <Button variant="outline" size="sm" onClick={() => handleStatusChange(user._id, 'active')}>
                               Unblock
                           </Button>
                       ) : (
                           <Button variant="destructive" size="sm" onClick={() => handleStatusChange(user._id, 'blocked')}>
                               Block
                           </Button>
                       )}
                       <div className="inline-block ml-2">
                           {user.role === 'admin' ? (
                               <Button variant="secondary" size="sm" onClick={() => handleRoleChange(user._id, 'user')}>
                                   Demote Admin
                               </Button>
                           ) : (
                               <Button variant="default" size="sm" onClick={() => handleRoleChange(user._id, 'admin')}>
                                   Make Admin
                               </Button>
                           )}
                       </div>
                       <div className="inline-block ml-2">
                          <ManageDevicesModal 
                             userId={user._id.toString()} 
                             initialMaxDevices={user.maxDevices} 
                             onUpdate={fetchUsers} 
                          />
                       </div>
                       <div className="inline-block ml-2">
                          <UserActions id={user._id.toString()} email={user.email} />
                       </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

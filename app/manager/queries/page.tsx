"use client";

import React, { useState, useEffect, useMemo } from "react";
import PortalShell from "@/components/layout/PortalShell";
import { StatCardsSkeleton, TableSkeleton, PageShellSkeleton } from "@/components/ui/Skeleton";
import { getCachedUser, setCachedUser, getMemoryCache, setMemoryCache } from "@/lib/clientCache";
import QueryCard from "@/components/queries/QueryCard";
import QueryModal from "@/components/queries/QueryModal";
import CreateQueryModal from "@/components/queries/CreateQueryModal";
import { StatusBadge, PriorityBadge } from "@/components/ui/Badge";
import { getUserAvatar } from "@/lib/avatarHelper";
import Image from "next/image";
import {
  HelpCircle,
  Search,
  Plus,
  ArrowUpRight,
  List,
  LayoutGrid,
  MessageSquare,
  Users,
  Shield,
  Eye,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
} from "lucide-react";
import { AuthSession, IQuery } from "@/lib/types";

// Helper to safely extract string ID from populated object or string ID
const getEntityId = (entity: any): string => {
  if (!entity) return "";
  if (typeof entity === "string") return entity;
  if (entity._id) return entity._id.toString();
  if (entity.userId) return entity.userId.toString();
  if (entity.id) return entity.id.toString();
  return "";
};

export default function ManagerQueriesPage() {
  const cachedQueries = getMemoryCache<IQuery[]>("manager_queries_list");
  const [currentUser, setCurrentUser] = useState<AuthSession | null>(() => getCachedUser());
  const [queries, setQueries] = useState<IQuery[]>(() => cachedQueries || []);
  const [activeTab, setActiveTab] = useState<"fromTeam" | "toAdmin">("fromTeam");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [selectedQuery, setSelectedQuery] = useState<IQuery | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [loading, setLoading] = useState(() => !cachedQueries);

  // Load saved view mode
  useEffect(() => {
    try {
      const saved = localStorage.getItem("nextone_manager_queries_view");
      if (saved === "table" || saved === "cards") {
        setViewMode(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleViewModeChange = (mode: "table" | "cards") => {
    setViewMode(mode);
    try {
      localStorage.setItem("nextone_manager_queries_view", mode);
    } catch {
      // ignore
    }
  };

  const fetchData = async () => {
    try {
      const [meRes, queriesRes] = await Promise.all([
        fetch("/api/auth/me"),
        fetch("/api/queries"),
      ]);
      if (meRes.ok) {
        const d = await meRes.json();
        setCurrentUser(d.user);
        setCachedUser(d.user);
      }
      if (queriesRes.ok) {
        const d = await queriesRes.json();
        const list = d.queries || [];
        setQueries(list);
        setMemoryCache("manager_queries_list", list);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const currentUserId = useMemo(() => {
    return (
      (currentUser as any)?._id?.toString() ||
      (currentUser as any)?.userId?.toString() ||
      ""
    );
  }, [currentUser]);

  // Tab counts with robust ID extraction
  const fromTeamCount = useMemo(() => {
    if (!currentUserId) return 0;
    return queries.filter((q) => {
      const assignedToId = getEntityId(q.assignedTo);
      const raisedById = getEntityId(q.raisedBy);
      return assignedToId === currentUserId && raisedById !== currentUserId;
    }).length;
  }, [queries, currentUserId]);

  const toAdminCount = useMemo(() => {
    if (!currentUserId) return 0;
    return queries.filter((q) => {
      const raisedById = getEntityId(q.raisedBy);
      return raisedById === currentUserId;
    }).length;
  }, [queries, currentUserId]);

  // Tab filtering
  const tabQueries = useMemo(() => {
    if (!currentUserId) return [];
    return queries.filter((q) => {
      const raisedById = getEntityId(q.raisedBy);
      const assignedToId = getEntityId(q.assignedTo);

      if (activeTab === "fromTeam") {
        // Queries assigned to this manager from team members
        return assignedToId === currentUserId && raisedById !== currentUserId;
      }
      // Queries raised by this manager to Admin
      return raisedById === currentUserId;
    });
  }, [queries, activeTab, currentUserId]);

  // Search and status filtering
  const filteredQueries = useMemo(() => {
    return tabQueries.filter((q) => {
      const matchesStatus = statusFilter === "all" || q.status === statusFilter;
      const matchesCategory = categoryFilter === "all" || q.category === categoryFilter;
      const matchesSearch =
        q.title.toLowerCase().includes(search.toLowerCase()) ||
        q.description.toLowerCase().includes(search.toLowerCase()) ||
        (q.raisedBy?.name && q.raisedBy.name.toLowerCase().includes(search.toLowerCase())) ||
        (q.queryId && q.queryId.toLowerCase().includes(search.toLowerCase()));
      return matchesStatus && matchesCategory && matchesSearch;
    });
  }, [tabQueries, statusFilter, categoryFilter, search]);

  const handleOpenQuery = (q: IQuery) => {
    setSelectedQuery(q);
    setIsModalOpen(true);
  };

  if (!currentUser) {
    return <PageShellSkeleton />;
  }

  if (loading) {
    return (
      <PortalShell
        user={currentUser}
        title="Team Queries & Escalation Desk"
        subtitle="Respond to employee inquiries or escalate issues to leadership"
      >
        <StatCardsSkeleton count={4} />
        <TableSkeleton rows={6} cols={5} />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      user={currentUser}
      title="Team Queries & Escalation Desk"
      subtitle="Answer employee inquiries, resolve blockers, escalate critical items to Admin, or consult executive leadership"
    >
      {/* Top Segmented Tabs and Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        {/* Main Segmented Tabs */}
        <div className="flex bg-slate-100 p-1.5 rounded-2xl border border-slate-200/90 shadow-2xs self-start sm:self-auto">
          <button
            onClick={() => setActiveTab("fromTeam")}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
              activeTab === "fromTeam"
                ? "bg-white text-indigo-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="w-4 h-4 text-cyan-600" />
            <span>Employee Inquiries ({fromTeamCount})</span>
          </button>
          <button
            onClick={() => setActiveTab("toAdmin")}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
              activeTab === "toAdmin"
                ? "bg-white text-indigo-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Shield className="w-4 h-4 text-indigo-600" />
            <span>My Inquiries to Admin ({toAdminCount})</span>
          </button>
        </div>

        {/* Action Button & View Switcher */}
        <div className="flex items-center gap-3">
          {/* Table vs Cards Toggle */}
          <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200 shadow-2xs">
            <button
              onClick={() => handleViewModeChange("table")}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                viewMode === "table"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="Table View"
            >
              <List className="w-4 h-4" />
              <span>Table</span>
            </button>
            <button
              onClick={() => handleViewModeChange("cards")}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                viewMode === "cards"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              title="Cards View"
            >
              <LayoutGrid className="w-4 h-4" />
              <span>Cards</span>
            </button>
          </div>

          {/* Ask Executive Admin */}
          <button
            onClick={() => setIsCreateOpen(true)}
            className="px-4 py-2.5 text-xs sm:text-sm font-extrabold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-2xl shadow-md shadow-purple-600/25 transition-all flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>Ask Executive Admin</span>
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="relative">
            <input
              type="text"
              placeholder="Search queries, blockers, subjects..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-64 sm:w-72 text-xs sm:text-sm bg-white border border-slate-200/90 rounded-2xl pl-10 pr-4 py-2.5 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 shadow-sm transition-all font-medium"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs sm:text-sm bg-white border border-slate-200/90 rounded-2xl px-4 py-2.5 text-slate-700 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 shadow-sm font-bold"
          >
            <option value="all">All Statuses ({tabQueries.length})</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="reopened">Reopened</option>
          </select>

          {/* Category Filter */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs sm:text-sm bg-white border border-slate-200/90 rounded-2xl px-4 py-2.5 text-slate-700 focus:outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500 shadow-sm font-bold"
          >
            <option value="all">All Categories</option>
            <option value="clarification">Clarification</option>
            <option value="technical">Technical</option>
            <option value="resource">Resource / Infra</option>
            <option value="other">General Operations</option>
          </select>
        </div>

        {/* Count summary badge */}
        <div className="text-xs font-mono font-bold text-slate-500 bg-white px-3.5 py-2 rounded-xl border border-slate-200/90 shadow-2xs">
          Showing {filteredQueries.length} of {tabQueries.length} {activeTab === "fromTeam" ? "Team Queries" : "Admin Inquiries"}
        </div>
      </div>

      {/* ================= DUAL VIEW: TABLE OR CARDS ================= */}
      {viewMode === "table" ? (
        /* TABLE VIEW */
        <div className="bg-white rounded-[28px] border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="px-6 py-4.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-900">
                {activeTab === "fromTeam"
                  ? "Subordinate Team Inquiries & Blockers"
                  : "My Direct Inquiries to Executive Admin"}{" "}
                ({filteredQueries.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {activeTab === "fromTeam"
                  ? "Click any row or inspect to collaborate, escalate to admin, or resolve"
                  : "Click any row to view executive updates and reply in thread"}
              </p>
            </div>
            <span className="text-xs font-mono font-bold text-slate-500 bg-white px-3 py-1.5 rounded-xl border border-slate-200">
              {filteredQueries.filter((q) => q.status === "open").length} Open Needs Attention
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-100 text-slate-500 uppercase tracking-wider text-[10px] font-black">
                <tr>
                  <th className="px-6 py-4">Query ID & Subject</th>
                  <th className="px-6 py-4">Raised By</th>
                  <th className="px-6 py-4">{activeTab === "fromTeam" ? "Handling Manager" : "Executive Recipient"}</th>
                  <th className="px-6 py-4">Category</th>
                  <th className="px-6 py-4">Priority</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Responses</th>
                  <th className="px-6 py-4">Logged On</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-14 text-center text-slate-400 font-medium">
                      <HelpCircle className="w-10 h-10 mx-auto mb-2 opacity-40 text-slate-400" />
                      <p className="font-bold text-slate-700">No queries found</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {activeTab === "fromTeam"
                          ? "No queries from your subordinate employees in this filter."
                          : "You have not raised any queries to Executive Admin yet."}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredQueries.map((q) => {
                    const isEscalated = Boolean(q.escalatedTo);

                    return (
                      <tr
                        key={q._id}
                        onClick={() => handleOpenQuery(q)}
                        className="hover:bg-slate-50/70 transition-colors group cursor-pointer"
                      >
                        {/* Query ID & Subject */}
                        <td className="px-6 py-4.5 max-w-[280px]">
                          <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                            <span className="text-[10px] font-mono font-black bg-slate-100 text-slate-800 px-2 py-0.5 rounded-lg border border-slate-200">
                              {q.queryId || `#${q._id.slice(-6)}`}
                            </span>
                            {isEscalated && (
                              <span className="text-[9px] font-extrabold bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded border border-purple-200 flex items-center gap-0.5">
                                <ArrowUpRight className="w-2.5 h-2.5" />
                                Escalated
                              </span>
                            )}
                          </div>
                          <p className="font-black text-slate-900 group-hover:text-indigo-600 transition-colors text-sm line-clamp-1">
                            {q.title}
                          </p>
                          <p className="text-slate-400 text-[11px] line-clamp-1 mt-0.5">
                            {q.description}
                          </p>
                        </td>

                        {/* Raised By */}
                        <td className="px-6 py-4.5">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl overflow-hidden bg-slate-100 ring-1 ring-slate-200 shrink-0">
                              <Image
                                src={getUserAvatar(q.raisedBy)}
                                alt={q.raisedBy?.name || "User"}
                                width={32}
                                height={32}
                                className="w-full h-full object-cover"
                                unoptimized
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 truncate">
                                {q.raisedBy?.name || "Anonymous"}
                              </p>
                              <p className="text-[10px] text-slate-400 capitalize">
                                {q.raisedBy?.role || "Associate"}
                              </p>
                            </div>
                          </div>
                        </td>

                        {/* Target Recipient */}
                        <td className="px-6 py-4.5">
                          <div className="text-xs font-semibold text-slate-700">
                            {q.assignedTo?.name || "Operations Team"}
                          </div>
                          {q.escalatedTo && (
                            <span className="text-[10px] text-purple-600 font-bold block mt-0.5">
                              → Escalated to Admin
                            </span>
                          )}
                        </td>

                        {/* Category */}
                        <td className="px-6 py-4.5">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                            {q.category}
                          </span>
                        </td>

                        {/* Priority */}
                        <td className="px-6 py-4.5">
                          <PriorityBadge priority={q.priority} />
                        </td>

                        {/* Status */}
                        <td className="px-6 py-4.5">
                          <StatusBadge status={q.status} />
                        </td>

                        {/* Responses */}
                        <td className="px-6 py-4.5">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
                            <MessageSquare className="w-3.5 h-3.5 text-indigo-600" />
                            <span>{q.responses?.length || 0}</span>
                          </span>
                        </td>

                        {/* Date */}
                        <td className="px-6 py-4.5 text-slate-500 font-mono text-[11px]">
                          {new Date(q.createdAt).toLocaleDateString("en-IN", {
                            month: "short",
                            day: "numeric",
                          })}
                        </td>

                        {/* Action */}
                        <td className="px-6 py-4.5 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => handleOpenQuery(q)}
                            className="px-3.5 py-2 text-xs font-extrabold text-indigo-700 bg-indigo-50 hover:bg-indigo-600 hover:text-white rounded-xl border border-indigo-200/80 shadow-2xs transition-all duration-200 inline-flex items-center gap-1.5 btn-action"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Inspect</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* CARDS VIEW */
        <div>
          {filteredQueries.length === 0 ? (
            <div className="bg-white rounded-[28px] p-12 border border-slate-200/90 text-center text-slate-400">
              <HelpCircle className="w-12 h-12 mx-auto mb-3 opacity-40 text-slate-400" />
              <h4 className="text-sm font-bold text-slate-700 mb-1">No queries found</h4>
              <p className="text-xs text-slate-500">
                {activeTab === "fromTeam"
                  ? "No queries from your subordinate employees in this filter."
                  : "You have not raised any queries to Executive Admin yet."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredQueries.map((q) => (
                <QueryCard
                  key={q._id}
                  query={q}
                  onClick={(query) => handleOpenQuery(query)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Query Detail / Response Modal */}
      <QueryModal
        query={selectedQuery}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        currentUser={currentUser}
        onQueryUpdated={(updated) => {
          setQueries((prev) => prev.map((q) => (q._id === updated._id ? updated : q)));
          setSelectedQuery(updated);
          fetchData();
        }}
      />

      {/* Create Query Modal */}
      <CreateQueryModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        currentUser={currentUser}
        onQueryCreated={() => {
          // Immediately switch to "toAdmin" tab so manager sees their newly created query
          setActiveTab("toAdmin");
          fetchData();
        }}
      />
    </PortalShell>
  );
}

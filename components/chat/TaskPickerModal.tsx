"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Modal } from "@/components/ui/Modal";
import { ITask } from "@/lib/types";
import { PriorityBadge, StatusBadge } from "@/components/ui/Badge";
import { Search, Briefcase, Loader2 } from "lucide-react";

interface TaskPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTask: (task: ITask) => void;
}

export function TaskPickerModal({ isOpen, onClose, onSelectTask }: TaskPickerModalProps) {
  const [tasks, setTasks] = useState<ITask[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    fetch("/api/tasks")
      .then((r) => r.json())
      .then((d) => setTasks(d.tasks || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.taskId && t.taskId.toLowerCase().includes(q)) ||
        (t.assignedTo?.name && t.assignedTo.name.toLowerCase().includes(q))
    );
  }, [tasks, search]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mention Task in Chat"
      description="Attach any task card to discuss progress or give instructions"
      maxWidth="lg"
    >
      <div className="space-y-4">
        <div className="relative">
          <input
            type="text"
            placeholder="Search tasks by title, ID, or assignee..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 border border-slate-200/80 rounded-2xl bg-white">
          {loading ? (
            <div className="py-10 flex items-center justify-center text-xs text-slate-400 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              <span>Loading tasks...</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No tasks found.</div>
          ) : (
            filtered.map((t) => (
              <button
                key={t._id}
                type="button"
                onClick={() => {
                  onSelectTask(t);
                  onClose();
                }}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-indigo-50/50 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <Briefcase className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span className="text-[10px] font-mono font-bold text-slate-400">
                      {t.taskId || `#${t._id.slice(-6)}`}
                    </span>
                    <StatusBadge status={t.status} />
                    <PriorityBadge priority={t.priority} />
                  </div>
                  <p className="text-xs font-bold text-slate-900 truncate">{t.title}</p>
                  {t.assignedTo?.name && (
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Assigned to: {t.assignedTo.name} • {t.progressPercentage || 0}% done
                    </p>
                  )}
                </div>
                <span className="text-[11px] font-bold text-indigo-600 shrink-0">Attach →</span>
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  );
}

export default TaskPickerModal;

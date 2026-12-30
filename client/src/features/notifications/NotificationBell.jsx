import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { createUserNotificationSocket } from '../../services/socket.js';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  receiveNotification,
} from './notificationSlice.js';

export function NotificationBell() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const { items, unreadCount, loading } = useSelector((state) => state.notifications);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!user?._id) return undefined;
    dispatch(fetchNotifications());
    const cleanup = createUserNotificationSocket({
      onNotification: (payload) => {
        if (payload?.notification) {
          dispatch(receiveNotification(payload.notification));
        }
      },
    });
    return cleanup;
  }, [dispatch, user?._id]);

  if (!user) return null;

  const handleOpenItem = async (item) => {
    if (!item.read) {
      await dispatch(markNotificationRead(item._id));
    }
    setOpen(false);
    if (item.linkPath) {
      navigate(item.linkPath);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Notifications"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) dispatch(fetchNotifications());
        }}
        className="w-full flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800/80 transition-colors"
      >
        <span className="inline-flex items-center gap-2">
          <Bell className="h-4 w-4 text-indigo-400" />
          Notifications
        </span>
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification center"
          className="absolute bottom-full left-0 mb-2 w-80 max-w-[90vw] rounded-xl border border-slate-700 bg-slate-900 shadow-2xl z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
            <span className="text-xs font-semibold text-white">
              Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => dispatch(markAllNotificationsRead())}
                className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-800">
            {loading && items.length === 0 ? (
              <p className="p-4 text-xs text-slate-400">Loading notifications...</p>
            ) : items.length === 0 ? (
              <p className="p-4 text-xs text-slate-400">No notifications yet.</p>
            ) : (
              items.slice(0, 20).map((item) => (
                <button
                  key={item._id}
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className={`w-full text-left px-3.5 py-2.5 hover:bg-slate-800/70 transition-colors ${
                    item.read ? 'opacity-70' : 'bg-indigo-500/5'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-slate-100">{item.title}</p>
                    {!item.read && (
                      <span className="mt-1 h-2 w-2 rounded-full bg-indigo-400 shrink-0" />
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">{item.message}</p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

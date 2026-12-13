import { useEffect, useRef, useState } from "react";
import { Conversation, Group } from "../lib/chatHistory";
import { useFloatingMenu } from "../lib/useFloatingMenu";
import { useTranslation } from "../lib/i18n";
import { buildFolderTree, flattenFolders } from "../lib/folders";

export interface ConversationMenuProps {
  conversation: Conversation;
  groups: Group[];
  onOpenInWindow: () => void;
  onTogglePin: () => void;
  onToggleUnread: () => void;
  onRename: () => void;
  onEditTags: () => void;
  onMoveToGroup: (groupId: string | null) => void;
  onCreateGroupAndMove: (name: string) => void;
  onToggleArchive: () => void;
  onDelete: () => void;
  onOpenInOpenWebUi: () => void;
  onCopyLink: () => void;
  onCopyAppLink: () => void;
  onExport: () => void;
}

export default function ConversationMenu({
  conversation,
  groups,
  onOpenInWindow,
  onTogglePin,
  onToggleUnread,
  onRename,
  onEditTags,
  onMoveToGroup,
  onCreateGroupAndMove,
  onToggleArchive,
  onDelete,
  onOpenInOpenWebUi,
  onCopyLink,
  onCopyAppLink,
  onExport,
}: ConversationMenuProps) {
  const { t } = useTranslation();
  const folderList = flattenFolders(buildFolderTree(groups));
  const [menuOpen, setMenuOpen] = useState(false);
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [openInMenuOpen, setOpenInMenuOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const mainMenu = useFloatingMenu<HTMLButtonElement, HTMLDivElement>(menuOpen, closeAll, {
    axis: "vertical",
    placement: "down",
    align: "right",
  });
  const subMenu = useFloatingMenu<HTMLButtonElement, HTMLDivElement>(submenuOpen, closeSubmenu, {
    axis: "horizontal",
    placement: "right",
    align: "top",
  });
  const openInMenu = useFloatingMenu<HTMLButtonElement, HTMLDivElement>(openInMenuOpen, closeOpenInSubmenu, {
    axis: "horizontal",
    placement: "right",
    align: "top",
  });
  const triggerRef = mainMenu.triggerRef;
  const groupItemRef = subMenu.triggerRef;
  const openInItemRef = openInMenu.triggerRef;

  useEffect(() => {
    if (!menuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        closeAll();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  function closeAll() {
    setMenuOpen(false);
    setSubmenuOpen(false);
    setOpenInMenuOpen(false);
    setNewGroupName("");
  }

  function closeSubmenu() {
    setSubmenuOpen(false);
  }

  function closeOpenInSubmenu() {
    setOpenInMenuOpen(false);
  }

  function toggleMenu() {
    setMenuOpen((v) => {
      if (v) {
        setSubmenuOpen(false);
        setOpenInMenuOpen(false);
      }
      return !v;
    });
  }

  function toggleSubmenu() {
    setOpenInMenuOpen(false);
    setSubmenuOpen((v) => !v);
  }

  function toggleOpenInSubmenu() {
    setSubmenuOpen(false);
    setOpenInMenuOpen((v) => !v);
  }

  function run(action: () => void) {
    action();
    closeAll();
  }

  return (
    <div className="conversation-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="conversation-menu-trigger"
        onClick={(e) => {
          e.stopPropagation();
          toggleMenu();
        }}
        title={t("ui.moreOptions")}
      >
        ⋮
      </button>
      {menuOpen && (
        <div
          ref={mainMenu.menuRef}
          className="picker-menu conversation-menu-list"
          style={mainMenu.style}
          onClick={(e) => e.stopPropagation()}
        >
          <button ref={openInItemRef} className="picker-option" type="button" onClick={toggleOpenInSubmenu}>
            {t("ui.openIn")} ▸
          </button>
          <hr className="picker-divider" />
          <button className="picker-option" type="button" onClick={() => run(onTogglePin)}>
            {conversation.pinned ? t("ui.unpin") : t("ui.pin")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onToggleUnread)}>
            {conversation.unread ? t("ui.markRead") : t("ui.markUnread")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onRename)}>
            {t("ui.rename")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onEditTags)}>
            {t("tags.menu")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onCopyLink)}>
            {t("ui.shareLink")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onCopyAppLink)}>
            {t("sidebar.copyAppLink")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onExport)}>
            {t("ui.export")}
          </button>
          <hr className="picker-divider" />

          <button ref={groupItemRef} className="picker-option" type="button" onClick={toggleSubmenu}>
            {t("folders.moveTo")}
          </button>
          <hr className="picker-divider" />

          <button className="picker-option" type="button" onClick={() => run(onToggleArchive)}>
            {conversation.archived ? t("ui.unarchive") : t("ui.archive")}
          </button>
          <button className="picker-option conversation-menu-delete" type="button" onClick={() => run(onDelete)}>
            {t("ui.delete")}
          </button>
        </div>
      )}
      {menuOpen && openInMenuOpen && (
        <div
          ref={openInMenu.menuRef}
          className="picker-menu conversation-menu-submenu"
          style={openInMenu.style}
          onClick={(e) => e.stopPropagation()}
        >
          <button className="picker-option" type="button" onClick={() => run(onOpenInWindow)}>
            {t("ui.newWindow")}
          </button>
          <button className="picker-option" type="button" onClick={() => run(onOpenInOpenWebUi)}>
            Open WebUI
          </button>
        </div>
      )}
      {menuOpen && submenuOpen && (
        <div
          ref={subMenu.menuRef}
          className="picker-menu conversation-menu-submenu"
          style={subMenu.style}
          onClick={(e) => e.stopPropagation()}
        >
          {conversation.group_id && (
            <button className="picker-option" type="button" onClick={() => run(() => onMoveToGroup(null))}>
              {t("folders.noFolder")}
            </button>
          )}
          {folderList
            .filter(({ group }) => group.id !== conversation.group_id)
            .map(({ group, depth }) => (
              <button
                className="picker-option"
                type="button"
                key={group.id}
                style={{ paddingLeft: 12 + depth * 14 }}
                onClick={() => run(() => onMoveToGroup(group.id))}
              >
                {group.name}
              </button>
            ))}
          <form
            className="conversation-menu-new-group"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newGroupName.trim()) return;
              run(() => onCreateGroupAndMove(newGroupName.trim()));
            }}
          >
            <input
              type="text"
              placeholder={t("folders.newFolderInline")}
              value={newGroupName}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setNewGroupName(e.target.value)}
            />
          </form>
        </div>
      )}
    </div>
  );
}

import React, { useRef, useEffect, useMemo } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { VaultEntry } from './types'
import { CustomCheckbox } from './CustomCheckbox'
import { EntryRow } from './EntryRow'

export interface EntryListProps {
  entries: VaultEntry[]
  username: string
  inTrash: boolean
  selectedIds: string[]
  selectedEntry: VaultEntry | null
  isMobile: boolean
  onToggleSelect: (id: string) => void
  onSelectEntry: (entry: VaultEntry) => void
  onDelete: (entry: VaultEntry, permanent?: boolean) => void
  onRestore: (id: string) => void
  onCopyPassword?: (val: string, label: string) => void
  onCopyUsername?: (val: string, label: string) => void
  onOpenMenu: (e: React.MouseEvent<HTMLButtonElement>, entry: VaultEntry) => void
  onBackgroundClick?: (e: React.MouseEvent) => void
  footer?: React.ReactNode
}

export function EntryList({
  entries,
  username,
  inTrash,
  selectedIds,
  selectedEntry,
  isMobile,
  onToggleSelect,
  onSelectEntry,
  onDelete,
  onRestore,
  onCopyPassword,
  onCopyUsername,
  onOpenMenu,
  onBackgroundClick,
  footer,
}: EntryListProps) {
  const parentRef = useRef<HTMLDivElement>(null)
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const rowVirtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 76,
    overscan: 8,
  })

  // Scroll to selected entry when it changes
  useEffect(() => {
    if (selectedEntry) {
      const idx = entries.findIndex((e) => e.id === selectedEntry.id)
      if (idx !== -1) {
        rowVirtualizer.scrollToIndex(idx, { align: 'auto' })
      }
    }
  }, [selectedEntry?.id])

  return (
    <div
      ref={parentRef}
      className={`list ${
        isMobile
          ? 'overflow-y-auto pr-0 pb-24 flex-1 min-h-0 h-[calc(100dvh-250px)] custom-scrollbar'
          : 'overflow-y-auto pr-2 pb-16 flex-1 min-h-0 h-full custom-scrollbar'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget && onBackgroundClick) {
          onBackgroundClick(e)
        }
      }}
    >
      <div
        className="relative w-full"
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
        }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const entry = entries[virtualRow.index]
          if (!entry) return null
          const isSelected = selectedEntry?.id === entry.id
          const isChecked = selectedIdSet.has(entry.id)

          return (
            <div
              key={entry.id}
              ref={rowVirtualizer.measureElement}
              data-index={virtualRow.index}
              className="absolute left-0 top-0 w-full pb-2 transition-transform duration-75"
              style={{
                transform: `translateY(${virtualRow.start}px)`,
                contentVisibility: 'auto',
                containIntrinsicSize: '0 76px',
              }}
            >
              <div className="flex items-center gap-2 group w-full">
                {/* Checkbox (visible on mobile, or on hover, or when checked) */}
                <div
                  className={`w-8 flex items-center justify-center shrink-0 transition-opacity duration-200 ${
                    isMobile || isChecked ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <CustomCheckbox checked={isChecked} onChange={() => onToggleSelect(entry.id)} />
                </div>

                <div className="flex-1 min-w-0">
                  <EntryRow
                    entry={entry}
                    username={username}
                    inTrash={inTrash}
                    isSelected={isSelected}
                    onEdit={() => onSelectEntry(entry)}
                    onDelete={(perm) => onDelete(entry, perm)}
                    onRestore={() => onRestore(entry.id)}
                    onCopyPassword={onCopyPassword}
                    onCopyUsername={onCopyUsername}
                    onOpenMenu={onOpenMenu}
                  />
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {footer}
    </div>
  )
}

export interface SheetIdentity {
  ata: string;
  item: string;
  uasg: string;
  fornecedor: string;
}

export interface ExistingSheetIdentity extends SheetIdentity {
  row: number;
  unresolved?: boolean;
}

export type ExistingSheetAction =
  | { kind: 'append'; index: number }
  | { kind: 'replace'; index: number; row: number }
  | { kind: 'duplicate' | 'ambiguous' | 'incomplete'; index: number };

export interface ExistingSheetIssue {
  index: number;
  reason: 'duplicate' | 'ambiguous' | 'incomplete' | 'protected';
}

export interface ExistingSheetResult {
  blob: Blob;
  appended: number;
  replaced: number;
  skipped: number;
  issues: ExistingSheetIssue[];
}

function normalizeText(value: string): string {
  return value.trim().replace(/^'/, '').toUpperCase()
    .replace(/\d+/g, digits => digits.replace(/^0+(?=\d)/, ''));
}

function normalizeDigits(value: string): string {
  return value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

function normalized(identity: SheetIdentity): SheetIdentity {
  return {
    ata: normalizeText(identity.ata),
    item: normalizeText(identity.item),
    uasg: normalizeDigits(identity.uasg),
    fornecedor: identity.fornecedor.replace(/\D/g, ''),
  };
}

function ataMayMatch(left: string, right: string): boolean {
  if (!left || left === right) return true;
  return (/^\d+$/.test(left) && right.startsWith(`${left}/`)) ||
    (/^\d+$/.test(right) && left.startsWith(`${right}/`));
}

/**
 * An incomplete identity is never treated as proof that an item is new.
 * Matching all four fields is required before replacing an existing row.
 */
export function planExistingSheetUpdates(
  existing: ExistingSheetIdentity[],
  selected: SheetIdentity[],
  mode: 'append' | 'replace',
  reviewedUnidentifiedRows = false,
): ExistingSheetAction[] {
  const rows = existing.map(row => ({ ...normalized(row), row: row.row, unresolved: row.unresolved === true, pending: false }))
    .filter(row => !reviewedUnidentifiedRows || row.ata || row.item || row.unresolved);
  const actions: ExistingSheetAction[] = [];

  selected.forEach((value, index) => {
    const item = normalized(value);
    if (!item.ata || !item.item || !item.uasg || !/^\d{1,6}$/.test(value.uasg.trim()) ||
      ![11, 14].includes(item.fornecedor.length)) {
      actions.push({ kind: 'incomplete', index });
      return;
    }

    const possible = rows.filter(row =>
      ataMayMatch(row.ata, item.ata) &&
      (!row.item || row.item === item.item) &&
      (!row.uasg || row.uasg === item.uasg),
    );
    if (possible.length === 0) {
      actions.push({ kind: 'append', index });
      rows.push({ ...item, row: 0, unresolved: false, pending: true });
      return;
    }

    const match = possible[0];
    if (possible.length !== 1 || match.ata !== item.ata || !match.item || !match.uasg ||
      !match.fornecedor || match.fornecedor !== item.fornecedor) {
      actions.push({ kind: 'ambiguous', index });
    } else if (mode === 'replace' && !match.pending) {
      actions.push({ kind: 'replace', index, row: match.row });
      match.pending = true;
    } else {
      actions.push({ kind: 'duplicate', index });
    }
  });
  return actions;
}

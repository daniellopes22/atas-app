import { describe, expect, it } from 'vitest';
import { planExistingSheetUpdates, type SheetIdentity } from '../src/lib/existingSheetIdentity';

const item: SheetIdentity = { ata: '0003/2025', item: '01', uasg: '001234', fornecedor: '00.111.222/0001-33' };

describe('identificação segura em planilhas existentes', () => {
  it('substitui somente uma linha identificada por ata, item, UASG e fornecedor', () => {
    const row = { ...item, ata: '3/2025', item: '1', uasg: '1234', row: 4 };
    expect(planExistingSheetUpdates([row], [item], 'replace')).toEqual([{ kind: 'replace', index: 0, row: 4 }]);
    expect(planExistingSheetUpdates([row], [item], 'append')).toEqual([{ kind: 'duplicate', index: 0 }]);
  });

  it('não supõe identidade quando faltam dados ou existem várias correspondências', () => {
    const row = { ...item, fornecedor: '', row: 4 };
    expect(planExistingSheetUpdates([row], [item], 'replace')).toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([{ ...item, row: 4 }, { ...item, row: 5 }], [item], 'replace'))
      .toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([{ ...item, fornecedor: '11999999000111', row: 4 }], [item], 'append'))
      .toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([{ ...item, ata: '12', row: 4 }], [{ ...item, ata: '12/2025' }], 'append'))
      .toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([], [{ ...item, uasg: '' }], 'append')).toEqual([{ kind: 'incomplete', index: 0 }]);
  });

  it('não insere itens repetidos no mesmo lote', () => {
    expect(planExistingSheetUpdates([], [item, item], 'append'))
      .toEqual([{ kind: 'append', index: 0 }, { kind: 'duplicate', index: 1 }]);
  });

  it('considera linhas incompletas e evita associar ata e item de órgãos distintos', () => {
    expect(planExistingSheetUpdates([{ ...item, ata: '', row: 9 }], [item], 'append'))
      .toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([{ ...item, uasg: '9876', row: 9 }], [item], 'append'))
      .toEqual([{ kind: 'append', index: 0 }]);
  });

  it('só ignora linhas sem ata e item após conferência explícita', () => {
    const row = { ...item, ata: '', item: '', uasg: '', fornecedor: '', row: 9 };
    expect(planExistingSheetUpdates([row], [item], 'append')).toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([row], [item], 'append', true)).toEqual([{ kind: 'append', index: 0 }]);
    expect(planExistingSheetUpdates([{ ...row, item: item.item }], [item], 'append', true))
      .toEqual([{ kind: 'ambiguous', index: 0 }]);
    expect(planExistingSheetUpdates([{ ...row, unresolved: true }], [item], 'append', true))
      .toEqual([{ kind: 'ambiguous', index: 0 }]);
  });
});

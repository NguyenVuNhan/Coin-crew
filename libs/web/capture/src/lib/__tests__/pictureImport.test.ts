import { describe, expect, it } from 'vitest';
import { parseVcbList, type BankLine } from '@cc/core-capture';
import { pictureText } from '../../test/pictures';
import { lineForServer } from '../pictureImport';

describe('lineForServer', () => {
  it('drops balanceAfter, seen and any field added later', () => {
    const line = { ...parseVcbList(pictureText(), 0).lines[0]!, somethingNew: 'secret' } as BankLine;
    expect(line.balanceAfter).toBe(153587);
    expect(Object.keys(lineForServer(line, 'key')).sort()).toEqual(
      ['amount', 'code', 'currency', 'date', 'direction', 'doubts', 'kind', 'last4', 'refKey', 'time', 'words'],
    );
    expect(JSON.stringify(lineForServer(line, 'key'))).not.toMatch(/1234567890|153587|secret/);
  });
});

import { describe, expect, it } from 'vitest';
import { parseEligibility } from './eligibility';

const A = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const B = '5LnceirzvTMr1Knv2gnw71iM96q35PEGeRZ7iRiXYzA7';
const C = '51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j';
const tiers = [{ name: 'Altın' }, { name: 'Gümüş' }];

describe('parseEligibility: plain lines', () => {
  it('reads addresses with an optional tier, in any separator', () => {
    const { entries, problems } = parseEligibility(`${A}\n${B},1\n\n ${A};0 `, tiers);
    expect(problems).toEqual([]);
    expect(entries).toEqual([
      { address: A, tierPosition: 0 },
      { address: B, tierPosition: 1 },
      { address: A, tierPosition: 0 },
    ]);
  });

  it('skips a header line and says which lines are wrong', () => {
    const { entries, problems } = parseEligibility(`address,tier\n${A},5\nnope\n${B},-1`, tiers);
    expect(entries).toEqual([]);
    expect(problems).toEqual(['satır 2: kademe 0-1 arasında olmalı', 'satır 3: geçersiz adres', 'satır 4: kademe 0-1 arasında olmalı']);
  });
});

describe('parseEligibility: the analytics panel export', () => {
  const header = 'kademe,kişi başı ödül,kullanıcı id,ad,e-posta,cüzdanlar,portföy $,365g hacim $,dondurulma';

  it('maps tiers by name and expands the wallets cell', () => {
    const csv = [header, `Altın,25,1,"Yılmaz, Ayşe",a@x.io,${A} ${B},100,200,2026-10-01`, `gümüş,10,2,Veli,v@x.io,"${C}",5,6,2026-10-01`].join('\n');
    const { entries, problems } = parseEligibility(csv, tiers);
    expect(problems).toEqual([]);
    expect(entries).toEqual([
      { address: A, tierPosition: 0 },
      { address: B, tierPosition: 0 },
      { address: C, tierPosition: 1 },
    ]);
  });

  it('reports tiers that do not exist here and people without wallets', () => {
    const csv = [header, `Bronz,5,3,X,x@x.io,${A},1,1,t`, `Altın,25,4,Y,y@x.io,,1,1,t`, `Altın,25,5,Z,z@x.io,0xnope,1,1,t`].join('\n');
    const { entries, problems } = parseEligibility(csv, tiers);
    expect(entries).toEqual([]);
    expect(problems).toEqual(['satır 3: cüzdan yok', 'satır 4: geçersiz adres', '"Bronz" adlı kademe bu kampanyada yok (kademe adları eski panelle aynı olmalı)']);
  });
});

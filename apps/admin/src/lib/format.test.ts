import { describe, expect, it } from 'vitest';
import { byType, csvCell, duration, makeBoardMetric, makeField, parseBoardMetric, parseField, pct, short, toCsv, usd } from './format';

describe('column keys', () => {
  it('turns a family metric and its param into the column key and back', () => {
    expect(makeField('category.bought_usd', 'meme')).toBe('category[meme].bought_usd');
    expect(parseField('category[meme].bought_usd')).toEqual({ metric: 'category.bought_usd', param: 'meme' });
  });

  it('keeps a Solana mint as it is (case-sensitive base58) and DEX names with dashes', () => {
    const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
    expect(makeField('token.held_usd', mint)).toBe(`token[${mint}].held_usd`);
    expect(parseField(`token[${mint}].held_usd`)).toEqual({ metric: 'token.held_usd', param: mint });
    expect(parseField('protocol[raydium-clmm].volume_usd')).toEqual({ metric: 'protocol.volume_usd', param: 'raydium-clmm' });
  });

  it('leaves plain metrics alone', () => {
    expect(makeField('portfolio_usd', null)).toBe('portfolio_usd');
    expect(makeField('portfolio_usd', 'meme')).toBe('portfolio_usd');
    expect(parseField('portfolio_usd')).toEqual({ metric: 'portfolio_usd', param: null });
  });

  it('reads and writes leaderboard metrics', () => {
    expect(makeBoardMetric('category.bought_usd', 'meme')).toBe('category.bought_usd|meme');
    expect(makeBoardMetric('tx_count', null)).toBe('tx_count');
    expect(parseBoardMetric('category.bought_usd|meme|')).toEqual({ metric: 'category.bought_usd', param: 'meme' });
    expect(parseBoardMetric('tx_count||')).toEqual({ metric: 'tx_count', param: null });
    expect(parseBoardMetric('category[ai].buy_count')).toEqual({ metric: 'category.buy_count', param: 'ai' });
    expect(parseBoardMetric(null)).toEqual({ metric: '', param: null });
  });
});

describe('numbers', () => {
  it('formats money compactly', () => {
    expect(usd(1_234_567)).toBe('$1.23M');
    expect(usd(12_500)).toBe('$12.5K');
    expect(usd(950.4)).toBe('$950');
    expect(usd(-20)).toBe('−$20');
    expect(usd(0)).toBe('$0');
    expect(usd(null)).toBe('—');
    expect(usd('12.5')).toBe('$12.5');
  });

  it('reads fractions as percentages', () => {
    expect(pct(0.153)).toBe('15%');
    expect(pct(0.05)).toBe('5%');
    expect(pct(0.0512)).toBe('5.1%');
    expect(pct(null)).toBe('—');
  });

  it('formats by catalog type', () => {
    expect(byType('usd', 1500)).toBe('$1,500');
    expect(byType('count', 1500)).toBe('1,500');
    expect(byType('enum', 'whale')).toBe('Whale (≥ $1M)');
    expect(byType('enum', 'meme', (s) => s.toUpperCase())).toBe('MEME');
    expect(byType('score', 0.456)).toBe('0.46');
    expect(byType('days', 12)).toBe('12 d');
    expect(byType(undefined, ['a', 'b'])).toBe('a, b');
    expect(byType('text', null)).toBe('—');
  });

  it('shortens addresses without changing their case', () => {
    expect(short('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263')).toBe('DezX…B263');
    expect(short('abc')).toBe('abc');
  });

  it('says how long a run took', () => {
    expect(duration('2026-01-01T00:00:00Z', '2026-01-01T00:00:42Z')).toBe('42 s');
    expect(duration('2026-01-01T00:00:00Z', '2026-01-01T00:03:05Z')).toBe('3 min 5 s');
    expect(duration('2026-01-01T00:00:00Z', '2026-01-01T01:12:00Z')).toBe('1 h 12 min');
  });
});

describe('CSV', () => {
  it('quotes cells that need it', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(12.5)).toBe('12.5');
    expect(csvCell(['w1', 'w2'])).toBe('w1 w2');
  });

  it('defuses spreadsheet formulas but keeps negative numbers', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@sum')).toBe("'@sum");
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell('-3')).toBe('-3');
  });

  it('builds a file with a header and CRLF line ends', () => {
    expect(toCsv(['a', 'b'], [[1, 'x,y'], [null, 2]])).toBe('a,b\r\n1,"x,y"\r\n,2\r\n');
  });
});

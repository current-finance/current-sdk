import { Decimal } from '../decimal';
import { AssetBorrow, AssetDeposit } from '../assets';
import {
  AssetConfiguration,
  EModeParams,
  InterestModel,
  Market,
} from '../market';
import { Obligation } from '../obligation';
import { coinMetadatas } from '../../config/coins';

// USDC as keyed in the bundled coin metadata (no 0x prefix), 6 decimals.
const USDC =
  'dba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const MARKET_TYPE = 'test::market::MainMarket';
const PRICE = Decimal.one();

const interestModel: InterestModel = {
  type: 'test',
  params: {
    baseBorrowRatePerSec: Decimal.zero(),
    borrowRateOnMidKink: Decimal.zero(),
    midKink: Decimal.fromString('0.5'),
    borrowRateOnHighKink: Decimal.zero(),
    highKink: Decimal.fromString('0.9'),
    maxBorrowRate: Decimal.zero(),
  },
};

function emodeParams(): EModeParams {
  return {
    asset: USDC,
    oracleBaseToken: 0,
    collateralFactor: Decimal.fromString('0.8'),
    liquidationFactor: Decimal.fromString('0.85'),
    liquidationIncentive: Decimal.zero(),
    borrowWeight: Decimal.one(),
    maxBorrowAmount: 0n,
    currentBorrowAmount: 0n,
    flashLoanFeeRate: Decimal.zero(),
    depositLimiter: { limit: 10n ** 18n, usage: 0n },
    borrowLimiter: { limit: 10n ** 18n, usage: 0n },
  };
}

interface MarketFixture {
  depositAmount?: bigint;
  borrowAmount?: bigint;
  reserve?: bigint;
  exchangeRate?: Decimal;
  borrowIndex?: Decimal;
}

// Market holding USDC at price 1. Defaults: 1,000 USDC deposited,
// 200 USDC borrowed, no reserve, exchange rate and borrow index of 1.
function makeMarket(fixture: MarketFixture = {}): Market {
  const depositAmount = fixture.depositAmount ?? 1_000_000_000n;
  const borrowAmount = fixture.borrowAmount ?? 200_000_000n;
  const config = new AssetConfiguration(
    USDC,
    interestModel,
    {
      minBorrowAmount: 0n,
      maxBorrowAmount: 0n,
      maxDepositAmount: 0n,
      repayFeeRate: Decimal.zero(),
      liquidationFeeRate: Decimal.zero(),
    },
    new AssetDeposit(
      {
        coinType: USDC,
        amount: depositAmount,
        usd: Decimal.fromBigInt(depositAmount / 1_000_000n),
        price: PRICE,
      },
      depositAmount,
      fixture.exchangeRate ?? Decimal.one(),
    ),
    new AssetBorrow(
      {
        coinType: USDC,
        amount: borrowAmount,
        usd: Decimal.fromBigInt(borrowAmount / 1_000_000n),
        price: PRICE,
      },
      fixture.borrowIndex ?? Decimal.one(),
    ),
    false,
    false,
    false,
    false,
    false,
    fixture.reserve ?? 0n,
  );
  return new Market(
    MARKET_TYPE,
    '0xmarket',
    [config],
    new Map([[0, [emodeParams()]]]),
    coinMetadatas,
  );
}

// Obligation with 1,000 USDC collateral (USD 1,000, weighted 800 at the 0.8
// collateral factor) and a 200 USDC borrow (USD 200, borrow weight 1).
function makeObligation(depositAmount: bigint = 1_000_000_000n): Obligation {
  return new Obligation({
    emodeGroupId: 0,
    deposits: [
      new AssetDeposit(
        {
          coinType: USDC,
          amount: depositAmount,
          usd: Decimal.fromString('1000'),
          price: PRICE,
        },
        depositAmount,
        Decimal.one(),
      ),
    ],
    borrows: [
      new AssetBorrow(
        {
          coinType: USDC,
          amount: 200_000_000n,
          usd: Decimal.fromString('200'),
          price: PRICE,
        },
        Decimal.one(),
      ),
    ],
  });
}

describe('Market.assetOnlyMarket', () => {
  it('accepts an asset present in the coin metadata', () => {
    const market = makeMarket();
    expect(() =>
      Market.assetOnlyMarket(MARKET_TYPE, '0xmarket', market.assets()),
    ).not.toThrow();
  });

  it('accepts a known asset given with a 0x prefix', () => {
    const config = makeMarket().assets()[0];
    const prefixed = new AssetConfiguration(
      `0x${USDC}`,
      config.interestModel,
      config.assetSetting,
      config.depositUsage,
      config.borrowUsage,
    );
    expect(() =>
      Market.assetOnlyMarket(MARKET_TYPE, '0xmarket', [prefixed]),
    ).not.toThrow();
  });

  it('rejects an asset missing from the coin metadata', () => {
    const config = makeMarket().assets()[0];
    const unknown = new AssetConfiguration(
      'deadbeef::unknown::UNKNOWN',
      config.interestModel,
      config.assetSetting,
      config.depositUsage,
      config.borrowUsage,
    );
    expect(() =>
      Market.assetOnlyMarket(MARKET_TYPE, '0xmarket', [unknown]),
    ).toThrow('Unknown asset');
  });
});

describe('Obligation.surplus', () => {
  it('applies the target LTV in currentLTV units, capped at max LTV', () => {
    const market = makeMarket();
    const obligation = makeObligation();
    // Collateral 1,000 (weighted 800 at the 0.8 factor, so maxLTV is 0.8),
    // weighted borrow 200. Capacity at a target is target * 1,000, capped
    // at the weighted 800.
    expect(obligation.surplus(market).toString()).toBe('600');
    expect(obligation.surplus(market, Decimal.one()).toString()).toBe('600');
    expect(
      obligation.surplus(market, Decimal.fromString('0.8')).toString(),
    ).toBe('600');
    expect(
      obligation.surplus(market, Decimal.fromString('0.5')).toString(),
    ).toBe('300');
    expect(
      obligation.surplus(market, Decimal.fromString('0.25')).toString(),
    ).toBe('50');
    expect(
      obligation.surplus(market, Decimal.fromString('0.1')).toString(),
    ).toBe('0');
  });

  it('makes maxBorrow respect the target LTV', () => {
    const market = makeMarket();
    const obligation = makeObligation();
    const atFull = obligation.maxBorrow(Decimal.one(), market, USDC, 6);
    const atHalf = obligation.maxBorrow(
      Decimal.fromString('0.5'),
      market,
      USDC,
      6,
    );
    // Surplus 600 vs 300 USD, 99% safety factor, price 1, 6 decimals.
    expect(atFull.toString()).toBe('594000000');
    expect(atHalf.toString()).toBe('297000000');
  });
});

describe('Obligation.withEstimateInterest', () => {
  it('updates USD values along with the estimated amounts', () => {
    const market = makeMarket({
      exchangeRate: Decimal.fromString('1.05'),
      borrowIndex: Decimal.fromString('1.1'),
    });
    const estimated = makeObligation().withEstimateInterest(market);

    const deposit = estimated.getDeposit(USDC);
    expect(deposit.amount()).toBe(1_050_000_000n);
    expect(deposit.usdValue.toString()).toBe('1050');

    const borrow = estimated.getBorrow(USDC);
    expect(borrow.amount()).toBe(220_000_000n);
    expect(borrow.usdValue.toString()).toBe('220');

    expect(estimated.netValue().toString()).toBe('830');
    expect(estimated.currentLTV(market).toString()).toBe(
      Decimal.fromString('220').divDecimal(Decimal.fromString('1050')).toString(),
    );
  });
});

describe('Obligation.maxWithdraw', () => {
  it('honours an explicit decimals of 0 instead of substituting the coin decimals', () => {
    // Oversized balances so the surplus-based amount is the binding limit.
    const market = makeMarket({
      depositAmount: 10n ** 15n,
      borrowAmount: 200_000_000n,
    });
    const obligation = makeObligation(10n ** 15n);
    // Surplus at target LTV 1 is 600 USD; 600 / (price 1 * factor 0.8) = 750
    // whole tokens when decimals is 0.
    expect(
      obligation.maxWithdraw(market, USDC, 0, Decimal.one()).toString(),
    ).toBe('750');
  });

  it('still falls back to the coin decimals when decimals is undefined', () => {
    const market = makeMarket({
      depositAmount: 10n ** 15n,
      borrowAmount: 200_000_000n,
    });
    const obligation = makeObligation(10n ** 15n);
    expect(
      obligation.maxWithdraw(market, USDC, undefined, Decimal.one()).toString(),
    ).toBe('750000000');
  });
});

describe('Market.getCashAvailable', () => {
  it('never returns a negative amount', () => {
    const market = makeMarket({
      depositAmount: 100_000_000n,
      borrowAmount: 150_000_000n,
    });
    expect(market.getCashAvailable(USDC)).toBe(0n);
  });

  it('accounts for the reserve', () => {
    const market = makeMarket({ reserve: 300_000_000n });
    expect(market.getCashAvailable(USDC)).toBe(500_000_000n);
    const drained = makeMarket({ reserve: 900_000_000n });
    expect(drained.getCashAvailable(USDC)).toBe(0n);
  });

  it('keeps maxBorrow and maxWithdraw at zero when no cash is available', () => {
    const market = makeMarket({
      depositAmount: 100_000_000n,
      borrowAmount: 150_000_000n,
    });
    const obligation = makeObligation();
    expect(
      obligation.maxBorrow(Decimal.one(), market, USDC, 6).toString(),
    ).toBe('0');
    expect(
      obligation.maxWithdraw(market, USDC, 6, Decimal.one()).toString(),
    ).toBe('0');
  });
});

import { CachedQueryClient } from '../cached-query';
import { QueryClient } from '../query';
import { AssetConfiguration } from '../../market-types/market';
import { Decimal } from '../../market-types/decimal';

const MARKET_TYPE = 'test::market::MainMarket';
const USDC =
  'dba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

function makeClient(): CachedQueryClient {
  return new CachedQueryClient({} as never, {
    protocolPackageId: '0x0',
    coinDecimalsRegistryId: '0x0',
    markets: [],
  } as never);
}

// Stand-in for a fetched configuration, tagged with the price it was
// valued at so tests can tell cached entries apart.
function configAtPrice(price: number | Decimal): AssetConfiguration {
  return {
    coinType: USDC,
    reserve: BigInt(Math.round(Number(price) * 100)),
  } as AssetConfiguration;
}

describe('CachedQueryClient asset cache', () => {
  const originalSingle = QueryClient.prototype.getAssetMarketOverview;
  const originalBatch = QueryClient.prototype.getAssetsMarketOverview;

  afterEach(() => {
    QueryClient.prototype.getAssetMarketOverview = originalSingle;
    QueryClient.prototype.getAssetsMarketOverview = originalBatch;
  });

  it('does not serve a valuation cached at a different price', async () => {
    let fetches = 0;
    QueryClient.prototype.getAssetMarketOverview = async (
      _market,
      _asset,
      price,
    ) => {
      fetches++;
      return configAtPrice(price);
    };
    const client = makeClient();

    const first = await client.getAssetMarketOverview(MARKET_TYPE, USDC, 1);
    const repriced = await client.getAssetMarketOverview(MARKET_TYPE, USDC, 2);
    const cached = await client.getAssetMarketOverview(MARKET_TYPE, USDC, 1);

    expect(first.reserve).toBe(100n);
    expect(repriced.reserve).toBe(200n);
    expect(cached.reserve).toBe(100n);
    expect(fetches).toBe(2);
  });

  it('treats a Decimal price and the equal number price as the same entry', async () => {
    let fetches = 0;
    QueryClient.prototype.getAssetMarketOverview = async (
      _market,
      _asset,
      price,
    ) => {
      fetches++;
      return configAtPrice(price);
    };
    const client = makeClient();

    await client.getAssetMarketOverview(
      MARKET_TYPE,
      USDC,
      Decimal.fromString('1.5'),
    );
    const again = await client.getAssetMarketOverview(MARKET_TYPE, USDC, 1.5);

    expect(again.reserve).toBe(150n);
    expect(fetches).toBe(1);
  });

  it('keys batched lookups by price as well', async () => {
    let fetches = 0;
    QueryClient.prototype.getAssetsMarketOverview = async (_market, assets) => {
      fetches++;
      return assets.map(({ price }) => configAtPrice(price));
    };
    const client = makeClient();

    const first = await client.getAssetsMarketOverview(MARKET_TYPE, [
      { assetType: USDC, price: 1 },
    ]);
    const repriced = await client.getAssetsMarketOverview(MARKET_TYPE, [
      { assetType: USDC, price: 3 },
    ]);
    const cached = await client.getAssetsMarketOverview(MARKET_TYPE, [
      { assetType: USDC, price: 1 },
    ]);

    expect(first[0].reserve).toBe(100n);
    expect(repriced[0].reserve).toBe(300n);
    expect(cached[0].reserve).toBe(100n);
    expect(fetches).toBe(2);
  });
});

import type { Compiler } from 'webpack';

// This shell is part of each native page, so it can paint before React's first
// setData. A veil rendered inside React cannot cover that initial empty frame.
export default class NativeTransitionShellPlugin {
  apply(compiler: Compiler) {
    compiler.hooks.thisCompilation.tap('NativeTransitionShell', (compilation) => {
      compilation.hooks.processAssets.tap({
        name: 'NativeTransitionShell',
        stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE,
      }, () => {
        for (const asset of compilation.getAssets()) {
          if (!/^pages\/.*\.wxml$/.test(asset.name)) continue;
          const source = asset.source.source().toString();
          if (!source.includes('is="taro_tmpl"')) continue;
          const shell = '<page-meta page-style="background-color: {{__storeSurface}};" />\n'
            + '<view wx:if="{{__storeNativeCover}}" class="store-native-route-cover" style="background-color: {{__storeSurface}};" catchtap="__storeBlockTouch" catchtouchmove="__storeBlockTouch" />\n';
          compilation.updateAsset(asset.name, new compiler.webpack.sources.RawSource(shell + source));
        }
      });
    });
  }
}

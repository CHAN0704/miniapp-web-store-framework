import { defineConfig } from '@tarojs/cli';
import path from 'path';

export default defineConfig({
  projectName: 'miniapp-web-store-framework',
  date: '2026-01-01',
  designWidth: 750,
  deviceRatio: {
    640: 2.34 / 2,
    750: 1,
    375: 2,
    828: 1.81 / 2,
  },
  sourceRoot: 'src',
  outputRoot: process.env.TARO_APP_OUTPUT_ROOT || (process.env.TARO_ENV === 'h5' ? 'dist-h5' : 'dist-weapp'),
  alias: {
    '@': path.resolve(__dirname, '..', 'src'),
  },
  plugins: [],
  defineConstants: {
    'process.env.TARO_APP_ADMIN_LOGIN_URL': JSON.stringify(process.env.TARO_APP_ADMIN_LOGIN_URL || ''),
    'process.env.TARO_APP_API_BASE': JSON.stringify(process.env.TARO_APP_API_BASE || 'http://127.0.0.1:3000/api'),
  },
  copy: {
    patterns: [],
    options: {},
  },
  framework: 'react',
  compiler: 'webpack5',
  cache: {
    enable: false,
  },
  mini: {
    // 多个页面复用同一批组件样式时，分包顺序不同会触发 chunk 顺序冲突；
    // 这些样式本身互不覆盖，忽略顺序即可。
    miniCssExtractPluginOption: {
      ignoreOrder: true,
    },
    postcss: {
      pxtransform: {
        enable: true,
        config: {},
      },
      url: {
        enable: true,
        config: {
          limit: 1024,
        },
      },
      cssModules: {
        enable: false,
      },
    },
  },
  h5: {
    publicPath: process.env.TARO_APP_PUBLIC_PATH || '/',
    staticDirectory: 'static',
    miniCssExtractPluginOption: {
      ignoreOrder: true,
      filename: 'css/[name].[hash].css',
      chunkFilename: 'css/[name].[chunkhash].css',
    },
    // 编译器警告不要在浏览器里铺全屏浮层，否则会盖住整站
    devServer: {
      client: {
        overlay: false,
      },
    },
    postcss: {
      autoprefixer: {
        enable: true,
        config: {},
      },
      cssModules: {
        enable: false,
      },
    },
  },
});

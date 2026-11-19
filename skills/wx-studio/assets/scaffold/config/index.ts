import { defineConfig, type UserConfigExport } from '@tarojs/cli'

// 模板占位符：PROJECT_NAME（构建产物名，英文连字符）
// 两个关键决策（经验教训）已固化，勿轻易改动：
//  1. terser ascii_only: false —— Taro 默认 true 会把产物中文全转 \uXXXX（体积×2+），
//     中文内容型小程序主包超 2048KB 限制的根因
//  2. h5 outputRoot: 'dist-h5' —— 与 weapp 的 dist 分离，防互相覆盖导致预览服务器 serve 错产物
export default defineConfig<'vite'>(async (merge) => {
  const baseConfig: UserConfigExport<'vite'> = {
    projectName: 'PROJECT_NAME',
    date: 'DATE_TODAY',
    designWidth: 750,
    deviceRatio: {
      640: 2.34 / 2,
      750: 1,
      375: 2,
      828: 1.81 / 2
    },
    sourceRoot: 'src',
    outputRoot: 'dist',
    plugins: ['@tarojs/plugin-generator'],
    defineConstants: {},
    copy: {
      patterns: [],
      options: {}
    },
    framework: 'react',
    compiler: {
      type: 'vite',
      vitePlugins: []
    },
    terser: {
      enable: true,
      config: {
        output: {
          ascii_only: false
        }
      }
    },
    mini: {
      postcss: {
        pxtransform: {
          enable: true,
          config: {}
        },
        cssModules: {
          enable: false,
          config: {
            namingPattern: 'module',
            generateScopedName: '[name]__[local]___[hash:base64:5]'
          }
        }
      }
    },
    h5: {
      ...({ outputRoot: 'dist-h5' } as unknown as Record<string, never>),
      publicPath: '/',
      staticDirectory: 'static',
      postcss: {
        autoprefixer: {
          enable: true,
          config: {}
        },
        cssModules: {
          enable: false,
          config: {
            namingPattern: 'module',
            generateScopedName: '[name]__[local]___[hash:base64:5]'
          }
        }
      }
    }
  }

  return merge({}, baseConfig, {})
})

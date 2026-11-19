// babel-preset-taro 更多选项和默认值：
// https://docs.taro.zone/docs/next/babel-config
module.exports = {
  presets: [
    ['taro', {
      framework: 'react',
      ts: true
    }]
  ],
  plugins: [
    // 必须 v7；v8 与 Taro babel 配置不兼容（踩坑档案）
    ['@babel/plugin-proposal-decorators', { legacy: true }]
  ]
}

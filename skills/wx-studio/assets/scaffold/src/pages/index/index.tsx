import { View, Text } from '@tarojs/components'
import { useDemoStore } from '../../stores/demo'
import './index.less'

/**
 * 示例首页 —— 演示标准页面结构：
 * token 类名（.card/.btn-primary/.hp）+ hoverClass 按压反馈 + zustand 选择器。
 */
export default function Index() {
  const count = useDemoStore((s) => s.count)
  const bump = useDemoStore((s) => s.bump)

  return (
    <View className='page'>
      <View className='card'>
        <Text className='title'>MINI_PROGRAM_NAME</Text>
        <Text className='sub'>Taro + React + TypeScript 脚手架已就绪</Text>
        <View className='btn-primary hp' hoverClass='hp' hoverStayTime={120} onClick={bump}>
          点了 {count} 次
        </View>
      </View>
    </View>
  )
}

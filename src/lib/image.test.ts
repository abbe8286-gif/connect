import { describe, expect, it } from 'vitest'
import { fitWithin, PHOTO_MAX_EDGE } from './image'

describe('fitWithin', () => {
  it('scales the longest edge down to the limit and keeps the aspect ratio', () => {
    expect(fitWithin(4032, 3024, PHOTO_MAX_EDGE)).toEqual({ width: 512, height: 384 })
    expect(fitWithin(1080, 1920, PHOTO_MAX_EDGE)).toEqual({ width: 288, height: 512 })
  })

  it('never enlarges small images', () => {
    expect(fitWithin(300, 200, PHOTO_MAX_EDGE)).toEqual({ width: 300, height: 200 })
  })

  it('keeps extreme panoramas at least one pixel tall', () => {
    expect(fitWithin(100000, 10, PHOTO_MAX_EDGE)).toEqual({ width: 512, height: 1 })
  })
})

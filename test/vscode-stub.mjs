// 只够渲染层用的最小 vscode 替身：配置一律返回默认值。
export const workspace = {
  getConfiguration: () => ({
    get: (_key, fallback) => fallback
  })
};
export default { workspace };

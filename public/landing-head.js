// 효과용 표시: 자바스크립트가 켜져 있고 움직임 줄이기가 꺼져 있을 때만 나타나기 효과를 써요.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('fx');

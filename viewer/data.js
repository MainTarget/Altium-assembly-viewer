const PROJECT = {
  name: 'Mini resistor board',
  rev: new Date().toLocaleString('ru-RU'),
  board: { width: 50, height: 30 },
  components: [
    { ref:'R1', value:'10k', footprint:'0603', x:12, y:9,  rot:0,  layer:'Top' },
    { ref:'R2', value:'10k', footprint:'0603', x:25, y:9,  rot:0,  layer:'Top' },
    { ref:'R3', value:'1k',  footprint:'0603', x:12, y:20, rot:90, layer:'Bottom' },
    { ref:'R4', value:'1k',  footprint:'0603', x:25, y:20, rot:90, layer:'Bottom' },
    { ref:'U1', value:'SOIC8 demo', footprint:'SOIC8', x:38, y:15, rot:0, layer:'Top' },
    { ref:'J1', value:'CONN4 demo', footprint:'CONN4', x:8, y:15, rot:90, layer:'Top' }
  ]
};

const test = require('node:test');
const assert = require('node:assert/strict');
const ws = require('../review-workspace.js');
const makeNet = (name,id) => ({name,id:'net:'+id,path:'board',kind:'pcb'});
const detect = names => ws.detectProtocolGroups(names.map(makeNet)).groups;

test('unnamed wires expose their endpoint aliases without merging different mux outputs', () => {
  const nets = ['SCL','SDA'].map((role,i)=>({
    ...makeNet('Unnamed network ('+i+')',i),kind:'schematic',
    displayName:'I2C_CLKMUX_'+role+' / I2C_CLK_'+role
  }));
  nets.push(makeNet('I2C_DAC_SDA',2),makeNet('I2C_DAC_SCL',3));
  const {groups,byNetId} = ws.detectProtocolGroups(nets,'board');
  assert.equal(groups.length,2);
  const mux = byNetId.get('net:0');
  assert.equal(mux.instance,'I2C_CLKMUX');
  assert.deepEqual([...mux.netIds],['net:0','net:1']);
  assert.equal(byNetId.get('net:1'),mux);
  assert.notEqual(byNetId.get('net:2'),mux);
});

test('a later saved alias can complete a group even when the first match is a singleton',()=>{
  const nets = [makeNet('SPI1_CLK',0),makeNet('I2C_MUX_SDA',1)];
  nets[0].names=['SPI1_CLK','I2C_MUX_SCL'];
  assert.equal(ws.detectProtocolGroups(nets).byNetId.get('net:0').protocol,'i2c');
});

test('instance numbers stay consistent across role-first and bus-first formats',()=>{
  const names=['UART_TX1','UART1_RX','I2C_CLKMUX_SCL0','I2C0_CLKMUX_SDA','SCK_SPI1','SPI1.MOSI','CAN-FD2_HIGH','CANFD2_LOW'];
  const groups=detect(names);
  assert.deepEqual(groups.map(g=>g.protocol).sort(),['can','i2c','spi','uart']);
  for (const group of groups) assert.equal(group.nets.length,2);
});

const examples = {
  rgmii:'RGMII1.TXD[0] RGMII1_TX_CTL', rmii:'RMII:CRS_DV RMII:REF_CLK',
  sgmii:'SGMII0_TX0_P SGMII0_TX0_N', gmii:'GMII_TXD[2] GMII_RXD2', mii:'MII.TX_CLK MII.RX_CLK',
  mdio:'ETH0_PHY_MDC ETH0_PHY_MDIO', ethernet:'ETH1_TRD0_P ETH1_TRD0_N',
  pcie:'PCI-E0_TX0+ PCIE0_TX0-', pxi:'PXIE_TRIG[0] PXIE_CLK', pci:'PCI_AD[2] PCI_FRAME#',
  sata:'SATA0_TX+ SATA0_TX-', m2:'M.2_PERST# M_2_CLKREQ#',serdes:'SERDES_RX1P SERDES_RX1N',
  lvds:'LVDS_DATA[3]_P LVDS_DATA[3]_N',rs485:'RS-485_A RS485_B',rs422:'RS422TX+ RS422TX-',
  rs232:'RS_232.TXD RS-232.RXD',uart:'UART1TX UART1RX USART2_TXD USART2_RXD',
  qspi:'QSPI_FLASH_IO[0] QSPI_FLASH_IO[1] QSPI_FLASH_~{CS}',spi:'SPI2.COPI SPI2-CIPO SPI2:SCK SPI2_CS#',
  i3c:'I3C1SCL I3C1SDA',smbus:'PMBUS_BAT_CLK PMBUS_BAT_DATA',i2c:'I²C_CLKMUX_SCL i2c-clkmux-sda',
  i2s:'I2S_CODEC_LR_CLK I2S_CODEC_BCLK',can:'CANH CANL',lin:'LIN2.TX LIN2.RX',
  usb:'USB_D+ USB_D-',hdmi:'HDMI_TMDS0+ HDMI_TMDS0-',mipi:'CSI2_CAM_D0_P CSI2_CAM_D0_N',
  ddr:'DDR3_DQ[0] DDR3_DQ1 DDR3_DQS0_P',sdio:'SDMMC1_CMD SDMMC1_DAT[0] SDMMC1_CLK',
  jtag:'SWCLK SWDIO',spacewire:'SPW0_DIN+ SPW0_DIN-',mil1553:'MIL-STD-1553_TX MIL-STD-1553_RX',
  encoder:'ENC1_A ENC1_B'
};
for (const [protocol,example] of Object.entries(examples))test('protocol naming / '+protocol,()=>{
  const names=example.split(' ');
  const groups=detect(names);
  assert.equal(groups.length,protocol==='uart'?2:1);
  assert.ok(groups.every(group=>group.protocol===protocol));
  assert.equal(groups.flatMap(group=>group.nets).length,names.length);
});

test('indices, suffixes, hierarchy and unmatched roles cannot join unrelated wires',()=>{
  for(const names of [['SCL0','SDA1'],['SCL_A','SDA_B'],['I2C_MUX0_SDA','I2C_MUX1_SCL'],
    ['I2C_SCL','I2C_SCL'],['/A/UART_TX','/B/UART_RX'],['CANARY','CANDY'],
    ['Net-(U1-SCL)','Net-(U1-SDA)'],['SPIKE_A','SPIKE_B'],['SPI_FLASH_EN','SPI_FLASH_POWER']]){
    assert.equal(detect(names).length,0,names.join(','));
  }
  assert.equal(detect(['SCL3','SDA3','SCL4','SDA4']).length,2);
});
test('real KiCad sheet pin names provide protocol evidence without changing connectivity',()=>{
  const diff=require('../design-diff.js');
  const sch=require('../schematic-renderer.js');
  const model=require('../net-model.js');
  const names=['I2C_CLKMUX_SCL','I2C_CLK_SCL','I2C_CLKMUX_SDA','I2C_CLK_SDA'];
  const defs=names.map((name,i)=>`(symbol "Local:P${i}" (symbol "P${i}_1_1"
    (pin passive line (at 0 0 0) (length 2.54) (name "${name}") (number "1"))))`).join('');
  const parts=names.map((_,i)=>`(symbol (lib_id "Local:P${i}") (at ${i%2*10} ${i<2?0:10} 0)
    (unit 1) (uuid "id${i}") (property "Reference" "U${i}"))`).join('');
  const wires=[0,10].map(y=>`(wire (pts (xy 0 ${y}) (xy 10 ${y})) (uuid "wire${y}"))`).join('');
  const path='mux.kicad_sch',content=`(kicad_sch (version 20260101) (lib_symbols ${defs}) ${parts} ${wires})`;
  const {nets}=model.build([{path,content}],new Map([[path,sch.build(diff.parse(content),path)]]));
  assert.equal(nets.length,2);
  assert.ok(nets.some(n=>n.displayName==='I2C_CLKMUX_SCL / I2C_CLK_SCL'));
  const {groups,byNetId}=ws.detectProtocolGroups(nets,path);
  assert.equal(groups.length,1);
  assert.equal(groups[0].protocol,'i2c');
  for(const net of nets){
    assert.deepEqual(net.names,[]);
    assert.equal(byNetId.get(net.id),groups[0]);
    assert.equal(model.relatedSchematicNets(nets,net.id).matches.length,1);
  }
});

test('analysis defaults respect the interface before a qualifier or a generic role',()=>{
  require('../trace-impedance-panel.js');
  const si=require('../fast-si.js');
  for(const [name,profile,preset] of [
    ['I2C_CLKMUX_SCL','i2c','serial'],['UART_DEBUG_TXD','uart','serial'],
    ['PMBUS_A_CLK','i2c','serial'],['SPI_FLASH_CIPO','spi','spi'],
    ['PCIE0_SLOT_TX0_P','pcie','pcie'],['USB_HUB_D-','usb2','usb'],
    ['RGMII_PHY_RXD[1]','rgmii','eth']
  ]){
    assert.equal(globalThis.KiCadTraceImpedancePanel.guessProtocol(name),profile,name);
    assert.equal(si.inferSignalPreset(name).id,preset,name);
  }
});

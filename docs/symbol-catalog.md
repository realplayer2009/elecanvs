# Symbol Catalog (`@elecanvs/symbols`)

> 本文档由脚本直接从 `@elecanvs/symbols` 的 `SYMBOL_LIBRARY` 自动生成。

## 总览

- **符号总数**：**94**（`packages/symbols/src/index.ts` 基础符号 60 个 + `packages/symbols/src/terminalWiringSymbols.ts` 端子接线图单色符号 8 个 + `packages/symbols/src/expansionSymbols.ts` 扩充符号 26 个）
- **分类数**：25
- **标准分布**：`GB/T 4728` 52 / `IEC 60617` 31 / `CUSTOM` 11
- **领域分布**：`power-secondary` 65 / `hybrid` 5 / `robotics-harness` 24
- **版权与来源说明**：见 [packages/symbols/PROVENANCE.md](../packages/symbols/PROVENANCE.md)
- **Schema**：见 [packages/symbols/schema/symbol-definition.schema.json](../packages/symbols/schema/symbol-definition.schema.json)

## 按分类汇总

| 分类               |   数量 |
| ------------------ | -----: |
| 10kV 电源与母线    |      3 |
| 10kV 执行机构      |      1 |
| 10kV 控制触点      |      4 |
| 10kV 信号指示      |      1 |
| 10kV 测量保护      |      4 |
| 端子与接地         |      2 |
| 机器人电源与安全   |      4 |
| 机器人控制与驱动   |      3 |
| 机器人执行器       |      3 |
| 10kV 一次/开关     |      2 |
| 机器人接插件与线束 |      2 |
| 柜内通用图元       |      5 |
| 电源与配电         |      3 |
| 控制与保护         |      6 |
| 操作器件           |      4 |
| 信号与报警         |      2 |
| 动力设备           |      4 |
| 传感与测量         |      4 |
| 辅助设备           |      1 |
| 电气元件           |      2 |
| 端子接线图         |      8 |
| 电力一次设备       |      8 |
| 过程仪表与控制     |      6 |
| 电子元件           |     10 |
| 机器人安全与人机   |      2 |
| **合计**           | **94** |

## 符号明细

### 10kV 电源与母线 (3)

| ID           | 名称        | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格   |
| ------------ | ----------- | -------- | --------- | ----------------- | -----: | ---------- |
| `dc_bus_pos` | 直流正母线  | `+KM`    | GB/T 4728 | `power-secondary` |      3 | DC220V+    |
| `dc_bus_neg` | 直流负母线  | `-KM`    | GB/T 4728 | `power-secondary` |      3 | DC220V-    |
| `fuse_fu`    | 熔断器 (FU) | `FU`     | GB/T 4728 | `power-secondary` |      2 | RT18-32 4A |

### 10kV 执行机构 (1)

| ID     | 名称              | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格 |
| ------ | ----------------- | -------- | --------- | ----------------- | -----: | -------- |
| `coil` | 继电器/分合闸线圈 | `K`      | GB/T 4728 | `power-secondary` |      2 | DC220V   |

### 10kV 控制触点 (4)

| ID                | 名称          | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格   |
| ----------------- | ------------- | -------- | --------- | ----------------- | -----: | ---------- |
| `contact_no`      | 常开触点 (NO) | `S`      | GB/T 4728 | `power-secondary` |      2 | NO         |
| `contact_nc`      | 常闭触点 (NC) | `QF-b`   | GB/T 4728 | `power-secondary` |      2 | NC         |
| `link_plate`      | 保护压板 (LP) | `LP`     | GB/T 4728 | `power-secondary` |      2 | 功能压板   |
| `selector_switch` | 转换开关 (SA) | `SA`     | GB/T 4728 | `power-secondary` |      3 | LW5-16/YH3 |

### 10kV 信号指示 (1)

| ID               | 名称       | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格   |
| ---------------- | ---------- | -------- | --------- | ----------------- | -----: | ---------- |
| `indicator_lamp` | 信号指示灯 | `H`      | IEC 60617 | `power-secondary` |      2 | LED DC220V |

### 10kV 测量保护 (4)

| ID                 | 名称               | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格           |
| ------------------ | ------------------ | -------- | --------- | ----------------- | -----: | ------------------ |
| `ct_secondary`     | 电流互感器 (CT)    | `TA`     | GB/T 4728 | `power-secondary` |      2 | 400/5A             |
| `ammeter`          | 电流表 (PA)        | `PA`     | IEC 60617 | `power-secondary` |      2 | 6L2-A 400/5A       |
| `vt_secondary`     | 电压互感器 (PT/VT) | `TV`     | GB/T 4728 | `power-secondary` |      3 | JDZX10-10 10/0.1kV |
| `protection_relay` | 微机保护装置       | `PR`     | CUSTOM    | `power-secondary` |      8 | PCS-9611 线路保护  |

### 端子与接地 (2)

| ID               | 名称          | 位号前缀 | 标准      | 领域     | 端口数 | 默认规格 |
| ---------------- | ------------- | -------- | --------- | -------- | -----: | -------- |
| `terminal_block` | 端子排 (X/1D) | `X`      | IEC 60617 | `hybrid` |      5 | UK-6N    |
| `ground_symbol`  | 保护接地 (PE) | `PE`     | IEC 60617 | `hybrid` |      1 | PE       |

### 机器人电源与安全 (4)

| ID               | 名称              | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格         |
| ---------------- | ----------------- | -------- | --------- | ------------------ | -----: | ---------------- |
| `battery_bms`    | 锂电池组 + BMS    | `BT`     | IEC 60617 | `robotics-harness` |      2 | 24V 40Ah LiFePO4 |
| `estop_button`   | 急停按钮 (E-Stop) | `SB`     | IEC 60617 | `robotics-harness` |      2 | NC 10A 蘑菇头    |
| `dcdc_converter` | DC-DC 电源模块    | `PS`     | IEC 60617 | `robotics-harness` |      4 | 24V→12V 10A      |
| `pdu_box`        | 电源分配盒 (PDU)  | `PDU`    | CUSTOM    | `robotics-harness` |      6 | 24V 60A 4路保险  |

### 机器人控制与驱动 (3)

| ID               | 名称              | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格             |
| ---------------- | ----------------- | -------- | --------- | ------------------ | -----: | -------------------- |
| `controller_ipc` | 主控工控机 (IPC)  | `U`      | CUSTOM    | `robotics-harness` |      5 | x86 + ROS2 + CANopen |
| `servo_driver`   | 伺服驱动器        | `DRV`    | CUSTOM    | `robotics-harness` |      7 | 24V 20A CANopen      |
| `can_terminator` | CAN 120Ω 终端电阻 | `RT`     | IEC 60617 | `robotics-harness` |      2 | 120Ω 0.25W           |

### 机器人执行器 (3)

| ID             | 名称            | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格            |
| -------------- | --------------- | -------- | --------- | ------------------ | -----: | ------------------- |
| `bldc_motor`   | 无刷伺服电机    | `M`      | IEC 60617 | `robotics-harness` |      3 | 400W 24V BLDC       |
| `encoder_enc`  | 光电/磁编码器   | `ENC`    | CUSTOM    | `robotics-harness` |      3 | 17-bit BiSS-C / ABZ |
| `lidar_sensor` | 激光雷达 / 相机 | `SEN`    | CUSTOM    | `robotics-harness` |      3 | 24V + Ethernet      |

### 10kV 一次/开关 (2)

| ID                | 名称          | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格         |
| ----------------- | ------------- | -------- | --------- | ----------------- | -----: | ---------------- |
| `breaker_qf`      | 断路器 (QF)   | `QF`     | GB/T 4728 | `power-secondary` |      4 | VS1-12/1250-31.5 |
| `disconnector_qs` | 隔离开关 (QS) | `QS`     | GB/T 4728 | `power-secondary` |      2 | GN19-12/1250     |

### 机器人接插件与线束 (2)

| ID               | 名称             | 位号前缀 | 标准   | 领域               | 端口数 | 默认规格        |
| ---------------- | ---------------- | -------- | ------ | ------------------ | -----: | --------------- |
| `connector_6pin` | 6Pin 接插件/航插 | `J`      | CUSTOM | `robotics-harness` |      6 | M12 / GX16-6P   |
| `can_hub`        | CAN 分线盒 (HUB) | `HUB`    | CUSTOM | `robotics-harness` |      6 | 4路隔离 CAN HUB |

### 柜内通用图元 (5)

| ID                      | 名称                  | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格         |
| ----------------------- | --------------------- | -------- | --------- | ----------------- | -----: | ---------------- |
| `functional_module`     | 通用功能模块/测控装置 | `U`      | GB/T 4728 | `power-secondary` |     16 | 通用功能模块     |
| `generic_component`     | 通用可配置元件        | `CU`     | CUSTOM    | `power-secondary` |      6 | CUSTOM COMPONENT |
| `terminal_strip`        | DIN 导轨端子排        | `X`      | GB/T 4728 | `power-secondary` |      8 | UK-2.5N 四位直通 |
| `group_box`             | 功能分组框            | `GROUP`  | CUSTOM    | `power-secondary` |      0 |                  |
| `cross_sheet_reference` | 跨图引用箭头          | `REF`    | CUSTOM    | `power-secondary` |      0 |                  |

### 电源与配电 (3)

| ID                | 名称                | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格         |
| ----------------- | ------------------- | -------- | --------- | ----------------- | -----: | ---------------- |
| `power_bus`       | 交流电源母线/干线   | `WB`     | GB/T 4728 | `power-secondary` |      6 | AC220/380V       |
| `power_supply`    | AC/DC 开关电源 (PS) | `PS`     | GB/T 4728 | `power-secondary` |      5 | AC220V/DC24V 10A |
| `surge_protector` | 浪涌保护器 (SPD)    | `SPD`    | GB/T 4728 | `power-secondary` |      5 | AC380V 3P+N      |

### 控制与保护 (6)

| ID                  | 名称               | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格                |
| ------------------- | ------------------ | -------- | --------- | ----------------- | -----: | ----------------------- |
| `contactor_coil`    | 接触器线圈 (KM)    | `KM`     | GB/T 4728 | `power-secondary` |      2 | AC220V                  |
| `thermal_relay`     | 热继电器 (FR)      | `FR`     | GB/T 4728 | `power-secondary` |      6 | LR2D 过载保护           |
| `time_relay`        | 时间继电器 (KT)    | `KT`     | GB/T 4728 | `power-secondary` |      4 | ST3P 0-60s              |
| `relay_coil`        | 中间继电器线圈 (K) | `K`      | GB/T 4728 | `power-secondary` |      2 | DC24V                   |
| `relay_module`      | 继电器模块 (RLY)   | `RLY`    | GB/T 4728 | `power-secondary` |      8 | DC24V 2CO               |
| `solid_state_relay` | 固态继电器 (SSR)   | `SSR`    | IEC 60617 | `power-secondary` |      4 | DC4-32V / AC24-480V 25A |

### 操作器件 (4)

| ID              | 名称          | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格     |
| --------------- | ------------- | -------- | --------- | ----------------- | -----: | ------------ |
| `pushbutton_no` | 常开按钮 (SB) | `SB`     | GB/T 4728 | `power-secondary` |      2 | NO 自复位    |
| `pushbutton_nc` | 常闭按钮 (SB) | `SB`     | GB/T 4728 | `power-secondary` |      2 | NC 自复位    |
| `limit_switch`  | 行程开关 (S)  | `S`      | GB/T 4728 | `power-secondary` |      2 | LX19 滚轮式  |
| `electric_lock` | 电磁锁 (EL)   | `EL`     | GB/T 4728 | `power-secondary` |      2 | DC24V 开锁型 |

### 信号与报警 (2)

| ID                  | 名称        | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格   |
| ------------------- | ----------- | -------- | --------- | ----------------- | -----: | ---------- |
| `indicator_lamp_hl` | 指示灯 (HL) | `HL`     | GB/T 4728 | `power-secondary` |      2 | LED AC220V |
| `buzzer`            | 蜂鸣器 (HA) | `HA`     | GB/T 4728 | `power-secondary` |      2 | DC24V 85dB |

### 动力设备 (4)

| ID               | 名称               | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格        |
| ---------------- | ------------------ | -------- | --------- | ----------------- | -----: | --------------- |
| `motor`          | 三相交流电动机 (M) | `M`      | GB/T 4728 | `power-secondary` |      4 | AC380V 三相异步 |
| `heater`         | 电加热器 (EH)      | `EH`     | GB/T 4728 | `power-secondary` |      2 | AC220V 100W     |
| `solenoid_valve` | 电磁阀线圈 (YV)    | `YV`     | GB/T 4728 | `power-secondary` |      2 | DC24V           |
| `inverter`       | 变频器 (UF)        | `UF`     | GB/T 4728 | `power-secondary` |      8 | AC380V 7.5kW    |

### 传感与测量 (4)

| ID                     | 名称              | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格           |
| ---------------------- | ----------------- | -------- | --------- | ----------------- | -----: | ------------------ |
| `pt100_sensor`         | PT100 温度传感器  | `PT`     | IEC 60617 | `hybrid`          |      2 | Pt100 A级 -50~350℃ |
| `temp_humidity_sensor` | 温湿度变送器 (TH) | `TH`     | IEC 60617 | `hybrid`          |      3 | 4-20mA -40~80℃     |
| `voltmeter`            | 直流电压表 (PV)   | `PV`     | GB/T 4728 | `power-secondary` |      2 | DC500V             |
| `energy_meter`         | 电能表 (PJ)       | `PJ`     | GB/T 4728 | `power-secondary` |      6 | AC380V 3相4线      |

### 辅助设备 (1)

| ID    | 名称       | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格    |
| ----- | ---------- | -------- | --------- | ----------------- | -----: | ----------- |
| `fan` | 风机 (FAN) | `FAN`    | GB/T 4728 | `power-secondary` |      3 | AC220V 50Hz |

### 电气元件 (2)

| ID          | 名称       | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格  |
| ----------- | ---------- | -------- | --------- | ----------------- | -----: | --------- |
| `resistor`  | 电阻器 (R) | `R`      | GB/T 4728 | `power-secondary` |      2 | 1kΩ 0.25W |
| `capacitor` | 电容器 (C) | `C`      | GB/T 4728 | `power-secondary` |      2 | 100nF 50V |

### 端子接线图 (8)

| ID                    | 名称            | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格           |
| --------------------- | --------------- | -------- | --------- | ----------------- | -----: | ------------------ |
| `tw_door_contact`     | 门触点          | `SQ`     | GB/T 4728 | `power-secondary` |      2 | 门禁联动常开触点   |
| `tw_overtemp_switch`  | 超温跳闸开关    | `ST`     | GB/T 4728 | `power-secondary` |      2 | 超温跳闸常闭触点   |
| `tw_relay_contact`    | 继电器触点      | `K`      | GB/T 4728 | `power-secondary` |      2 | 继电器转换触点     |
| `tw_buzzer`           | 内部蜂鸣器      | `HA`     | GB/T 4728 | `power-secondary` |      2 | DC24V 内部蜂鸣器   |
| `tw_fan_remote`       | 风机远传信号    | `XF`     | GB/T 4728 | `power-secondary` |      2 | 风机运行远传干接点 |
| `tw_single_phase_fan` | 单相风机        | `FAN`    | GB/T 4728 | `power-secondary` |      3 | AC220V 50Hz        |
| `tw_power_switch`     | 电源开关        | `QS`     | GB/T 4728 | `power-secondary` |      2 | AC220V 电源开关    |
| `tw_ac_inlet`         | 220VAC 电源入口 | `AC`     | GB/T 4728 | `power-secondary` |      2 | AC220V 50Hz        |

### 电力一次设备 (8)

| ID                  | 名称                     | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格           |
| ------------------- | ------------------------ | -------- | --------- | ----------------- | -----: | ------------------ |
| `power_transformer` | 双绕组电力变压器 (T)     | `T`      | GB/T 4728 | `power-secondary` |      6 | 10kV/0.4kV 1250kVA |
| `surge_arrester`    | 氧化锌避雷器 (F)         | `F`      | GB/T 4728 | `power-secondary` |      2 | 10kV 避雷器        |
| `capacitor_bank`    | 并联电容器组 (C)         | `C`      | GB/T 4728 | `power-secondary` |      3 | 10kV 300kvar       |
| `reactor`           | 串联电抗器 (L)           | `L`      | GB/T 4728 | `power-secondary` |      2 | 10kV 600A          |
| `ats_transfer`      | 双电源自动切换装置 (ATS) | `ATS`    | GB/T 4728 | `power-secondary` |      4 | AC400V 250A        |
| `contactor_main`    | 交流接触器主触点 (KM)    | `KM`     | GB/T 4728 | `power-secondary` |      6 | AC400V 100A        |
| `soft_starter`      | 软起动器 (SS)            | `SS`     | GB/T 4728 | `power-secondary` |      7 | AC380V 75kW        |
| `brake_resistor`    | 制动电阻 (R)             | `R`      | IEC 60617 | `power-secondary` |      2 | 100Ω 2kW           |

### 过程仪表与控制 (6)

| ID                     | 名称              | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格       |
| ---------------------- | ----------------- | -------- | --------- | ----------------- | -----: | -------------- |
| `signal_isolator`      | 信号隔离器 (SI)   | `SI`     | IEC 60617 | `power-secondary` |      4 | 4–20mA 隔离    |
| `safety_relay`         | 安全继电器 (KA)   | `KA`     | IEC 60617 | `hybrid`          |      9 | 双通道急停监控 |
| `proximity_sensor`     | 接近开关 (SQ)     | `SQ`     | IEC 60617 | `power-secondary` |      3 | 三线 NPN DC24V |
| `photoelectric_sensor` | 光电传感器 (SP)   | `SP`     | IEC 60617 | `power-secondary` |      3 | 三线 PNP DC24V |
| `float_switch`         | 浮球液位开关 (SL) | `SL`     | IEC 60617 | `power-secondary` |      2 | 两线式液位开关 |
| `pressure_switch`      | 压力开关 (SP)     | `SP`     | IEC 60617 | `power-secondary` |      3 | SPDT 0–1.6MPa  |

### 电子元件 (10)

| ID                  | 名称                  | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格         |
| ------------------- | --------------------- | -------- | --------- | ------------------ | -----: | ---------------- |
| `diode`             | 二极管 (D)            | `D`      | IEC 60617 | `robotics-harness` |      2 | 1N4007           |
| `led`               | 发光二极管 (LED)      | `LED`    | IEC 60617 | `robotics-harness` |      2 | Ø3mm 红          |
| `npn_transistor`    | NPN 双极型晶体管 (VT) | `VT`     | IEC 60617 | `robotics-harness` |      3 | S8050            |
| `mosfet_n`          | N 沟道 MOSFET (VF)    | `VF`     | IEC 60617 | `robotics-harness` |      3 | IRF540N          |
| `opamp`             | 运算放大器 (U)        | `U`      | IEC 60617 | `robotics-harness` |      5 | LM358            |
| `ldo_regulator`     | 线性稳压器 (VR)       | `VR`     | IEC 60617 | `robotics-harness` |      4 | AMS1117-3.3      |
| `crystal`           | 石英晶振 (Y)          | `Y`      | IEC 60617 | `robotics-harness` |      2 | 16MHz HC-49S     |
| `can_transceiver`   | CAN 收发器 (U)        | `U`      | IEC 60617 | `robotics-harness` |      6 | MCP2551          |
| `rs485_transceiver` | RS-485 收发器 (U)     | `U`      | IEC 60617 | `robotics-harness` |      8 | MAX485           |
| `mcu_module`        | 微控制器核心板 (MCU)  | `MCU`    | IEC 60617 | `robotics-harness` |      8 | STM32 32-bit MCU |

### 机器人安全与人机 (2)

| ID               | 名称                | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格      |
| ---------------- | ------------------- | -------- | --------- | ------------------ | -----: | ------------- |
| `teach_pendant`  | 机器人示教器 (TP)   | `TP`     | IEC 60617 | `robotics-harness` |      7 | 使能器 + 急停 |
| `safety_scanner` | 安全激光扫描仪 (SS) | `SS`     | IEC 60617 | `robotics-harness` |      7 | OSSD 双通道   |

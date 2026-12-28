# Symbol Catalog (`@elecanvs/symbols`)

> 本文档由 `@elecanvs/symbols` 的 `SYMBOL_LIBRARY` 与 `EXTENSION_SYMBOL_PACKS` 自动生成。

## 总览

- **内置符号**：**107**（`packages/symbols/src/builtinSymbols.ts` 64 个（含无图形、单端口的「单端点」元件 `single_endpoint` 与竖直 L/N 母线 `bus_ln_vertical`）+ `terminalWiringSymbols.ts` 端子接线图单色符号 8 个 + `expansionSymbols.ts` 扩展符号 26 个 + `powerFlags.ts` 单端点电源符号 9 个）
- **扩展符号包**：**2** 个包、**61** 个默认安装符号（不计入内置 107 个，按自身规范分类展示）
- **符号总数**：**168**
- **分类**：13 个规范分类（`taxonomy.ts`），归并为 4 个内置大类 + 自定义 + 已删除 + 最近使用；旧 10kV / 机器人分类名自动归并到规范分类
- **标准分布（内置）**：`GB/T 4728` 63 / `IEC 60617` 32 / `CUSTOM` 12
- **领域分布（内置）**：`power-secondary` 76 / `hybrid` 7 / `robotics-harness` 24
- **版权与来源说明**：见 [packages/symbols/PROVENANCE.md](../packages/symbols/PROVENANCE.md)
- **Schema**：见 [packages/symbols/schema/symbol-definition.schema.json](../packages/symbols/schema/symbol-definition.schema.json)

## 分类体系与按分类汇总

| 大类         | 规范分类     | 内置数量 |
| ------------ | ------------ | -------: |
| 电源与配电   | 电源与配电   |       16 |
| 电源与配电   | 电力一次设备 |       10 |
| 电源与配电   | 动力设备     |        5 |
| 控制与保护   | 开关与保护   |        8 |
| 控制与保护   | 主令电器     |        8 |
| 控制与保护   | 信号与报警   |        3 |
| 控制与保护   | 传感与测量   |        9 |
| 控制与保护   | 测量与保护   |        6 |
| 电子与机器人 | 电子元件     |       12 |
| 电子与机器人 | 机器人系统   |       14 |
| 柜体与接线   | 端子与接地   |        3 |
| 柜体与接线   | 柜内通用图元 |        5 |
| 柜体与接线   | 端子接线图   |        8 |
|              | **合计**     |  **107** |

## 内置符号明细

### 电源与配电 (16)

| ID                   | 名称                  | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格         |
| -------------------- | --------------------- | -------- | --------- | ----------------- | -----: | ---------------- |
| `dc_bus_pos`         | 直流正母线            | `+KM`    | GB/T 4728 | `power-secondary` |      3 | DC220V+          |
| `dc_bus_neg`         | 直流负母线            | `-KM`    | GB/T 4728 | `power-secondary` |      3 | DC220V-          |
| `fuse_fu`            | 熔断器 (FU)           | `FU`     | GB/T 4728 | `power-secondary` |      2 | RT18-32 4A       |
| `power_bus`          | 交流电源母线/干线     | `WB`     | GB/T 4728 | `power-secondary` |      6 | AC220/380V       |
| `bus_ln_vertical`    | L/N 竖直母线          | `BUS`    | GB/T 4728 | `power-secondary` |     12 | AC220V           |
| `power_supply`       | AC/DC 开关电源 (PS)   | `PS`     | GB/T 4728 | `power-secondary` |      5 | AC220V/DC24V 10A |
| `surge_protector`    | 浪涌保护器 (SPD)      | `SPD`    | GB/T 4728 | `power-secondary` |      5 | AC380V 3P+N      |
| `power_flag_l`       | 单端电源 L（火线）    | `PW`     | GB/T 4728 | `power-secondary` |      1 | AC220V           |
| `power_flag_n`       | 单端电源 N（零线）    | `PW`     | GB/T 4728 | `power-secondary` |      1 | AC220V           |
| `power_flag_l1`      | 单端电源 L1（第一相） | `PW`     | GB/T 4728 | `power-secondary` |      1 | AC380V           |
| `power_flag_l2`      | 单端电源 L2（第二相） | `PW`     | GB/T 4728 | `power-secondary` |      1 | AC380V           |
| `power_flag_l3`      | 单端电源 L3（第三相） | `PW`     | GB/T 4728 | `power-secondary` |      1 | AC380V           |
| `power_flag_pe`      | 单端保护接地 PE       | `PW`     | GB/T 4728 | `power-secondary` |      1 | PE               |
| `power_flag_24v`     | 单端电源 +24V         | `PW`     | GB/T 4728 | `power-secondary` |      1 | DC24V            |
| `power_flag_0v`      | 单端电源 0V           | `PW`     | GB/T 4728 | `power-secondary` |      1 | DC24V            |
| `power_flag_generic` | 电源                  | `PW`     | GB/T 4728 | `power-secondary` |      1 |                  |

### 电力一次设备 (10)

| ID                  | 名称                     | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格           |
| ------------------- | ------------------------ | -------- | --------- | ----------------- | -----: | ------------------ |
| `breaker_qf`        | 断路器 (QF)              | `QF`     | GB/T 4728 | `power-secondary` |      4 | VS1-12/1250-31.5   |
| `disconnector_qs`   | 隔离开关 (QS)            | `QS`     | GB/T 4728 | `power-secondary` |      2 | GN19-12/1250       |
| `power_transformer` | 双绕组电力变压器 (T)     | `T`      | GB/T 4728 | `power-secondary` |      6 | 10kV/0.4kV 1250kVA |
| `surge_arrester`    | 氧化锌避雷器 (F)         | `F`      | GB/T 4728 | `power-secondary` |      2 | 10kV 避雷器        |
| `capacitor_bank`    | 并联电容器组 (C)         | `C`      | GB/T 4728 | `power-secondary` |      3 | 10kV 300kvar       |
| `reactor`           | 串联电抗器 (L)           | `L`      | GB/T 4728 | `power-secondary` |      2 | 10kV 600A          |
| `ats_transfer`      | 双电源自动切换装置 (ATS) | `ATS`    | GB/T 4728 | `power-secondary` |      4 | AC400V 250A        |
| `contactor_main`    | 交流接触器主触点 (KM)    | `KM`     | GB/T 4728 | `power-secondary` |      6 | AC400V 100A        |
| `soft_starter`      | 软起动器 (SS)            | `SS`     | GB/T 4728 | `power-secondary` |      7 | AC380V 75kW        |
| `brake_resistor`    | 制动电阻 (R)             | `R`      | IEC 60617 | `power-secondary` |      2 | 100Ω 2kW           |

### 动力设备 (5)

| ID               | 名称               | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格        |
| ---------------- | ------------------ | -------- | --------- | ----------------- | -----: | --------------- |
| `motor`          | 三相交流电动机 (M) | `M`      | GB/T 4728 | `power-secondary` |      4 | AC380V 三相异步 |
| `heater`         | 电加热器 (EH)      | `EH`     | GB/T 4728 | `power-secondary` |      2 | AC220V 100W     |
| `solenoid_valve` | 电磁阀线圈 (YV)    | `YV`     | GB/T 4728 | `power-secondary` |      2 | DC24V           |
| `inverter`       | 变频器 (UF)        | `UF`     | GB/T 4728 | `power-secondary` |      8 | AC380V 7.5kW    |
| `fan`            | 风机 (FAN)         | `FAN`    | GB/T 4728 | `power-secondary` |      3 | AC220V 50Hz     |

### 开关与保护 (7)

| ID                  | 名称                  | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格                |
| ------------------- | --------------------- | -------- | --------- | ----------------- | -----: | ----------------------- |
| `coil`              | 继电器/分合闸线圈     | `K`      | GB/T 4728 | `power-secondary` |      2 | DC220V                  |
| `contactor_coil`    | 接触器线圈 (KM)       | `KM`     | GB/T 4728 | `power-secondary` |      2 | AC220V                  |
| `thermal_relay`     | 热继电器 (FR)         | `FR`     | GB/T 4728 | `power-secondary` |      6 | LR2D 过载保护           |
| `time_relay`        | 时间继电器 (KT)       | `KT`     | GB/T 4728 | `power-secondary` |      4 | ST3P 0-60s              |
| `relay_coil`        | 中间继电器线圈 (K)    | `K`      | GB/T 4728 | `power-secondary` |      2 | DC24V                   |
| `relay_module`      | 继电器模块 (RLY, 2CO) | `RLY`    | GB/T 4728 | `power-secondary` |      8 | DC24V 2CO               |
| `relay_module_1co`  | 继电器模块 (RLY, 1CO) | `RLY`    | GB/T 4728 | `power-secondary` |      5 | DC24V 1CO               |
| `solid_state_relay` | 固态继电器 (SSR)      | `SSR`    | IEC 60617 | `power-secondary` |      4 | DC4-32V / AC24-480V 25A |

### 主令电器 (8)

| ID                | 名称          | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格     |
| ----------------- | ------------- | -------- | --------- | ----------------- | -----: | ------------ |
| `contact_no`      | 常开触点 (NO) | `S`      | GB/T 4728 | `power-secondary` |      2 | NO           |
| `contact_nc`      | 常闭触点 (NC) | `QF-b`   | GB/T 4728 | `power-secondary` |      2 | NC           |
| `link_plate`      | 保护压板 (LP) | `LP`     | GB/T 4728 | `power-secondary` |      2 | 功能压板     |
| `selector_switch` | 转换开关 (SA) | `SA`     | GB/T 4728 | `power-secondary` |      3 | LW5-16/YH3   |
| `pushbutton_no`   | 常开按钮 (SB) | `SB`     | GB/T 4728 | `power-secondary` |      2 | NO 自复位    |
| `pushbutton_nc`   | 常闭按钮 (SB) | `SB`     | GB/T 4728 | `power-secondary` |      2 | NC 自复位    |
| `limit_switch`    | 行程开关 (S)  | `S`      | GB/T 4728 | `power-secondary` |      2 | LX19 滚轮式  |
| `electric_lock`   | 电磁锁 (EL)   | `EL`     | GB/T 4728 | `power-secondary` |      2 | DC24V 开锁型 |

### 信号与报警 (3)

| ID                  | 名称        | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格   |
| ------------------- | ----------- | -------- | --------- | ----------------- | -----: | ---------- |
| `indicator_lamp`    | 信号指示灯  | `H`      | IEC 60617 | `power-secondary` |      2 | LED DC220V |
| `indicator_lamp_hl` | 指示灯 (HL) | `HL`     | GB/T 4728 | `power-secondary` |      2 | LED AC220V |
| `buzzer`            | 蜂鸣器 (HA) | `HA`     | GB/T 4728 | `power-secondary` |      2 | DC24V 85dB |

### 传感与测量 (9)

| ID                     | 名称                  | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格                         |
| ---------------------- | --------------------- | -------- | --------- | ----------------- | -----: | -------------------------------- |
| `pt100_sensor`         | PT100 温度传感器      | `PT`     | IEC 60617 | `hybrid`          |      3 | Pt100 A级 -50~350℃ 三线制        |
| `pt100_transmitter`    | PT100 温度变送器 (TT) | `TT`     | IEC 60617 | `hybrid`          |      5 | PT100 三线制输入 / 两线制 4–20mA |
| `temp_humidity_sensor` | 温湿度变送器 (TH)     | `TH`     | IEC 60617 | `hybrid`          |      4 | DC24V RS485 -40~80℃              |
| `voltmeter`            | 直流电压表 (PV)       | `PV`     | GB/T 4728 | `power-secondary` |      2 | DC500V                           |
| `energy_meter`         | 电能表 (PJ)           | `PJ`     | GB/T 4728 | `power-secondary` |      6 | AC380V 3相4线                    |
| `proximity_sensor`     | 接近开关 (SQ)         | `SQ`     | IEC 60617 | `power-secondary` |      3 | 三线 NPN DC24V                   |
| `photoelectric_sensor` | 光电传感器 (SP)       | `SP`     | IEC 60617 | `power-secondary` |      3 | 三线 PNP DC24V                   |
| `float_switch`         | 浮球液位开关 (SL)     | `SL`     | IEC 60617 | `power-secondary` |      2 | 两线式液位开关                   |
| `pressure_switch`      | 压力开关 (SP)         | `SP`     | IEC 60617 | `power-secondary` |      3 | SPDT 0–1.6MPa                    |

### 测量与保护 (6)

| ID                 | 名称               | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格           |
| ------------------ | ------------------ | -------- | --------- | ----------------- | -----: | ------------------ |
| `ct_secondary`     | 电流互感器 (CT)    | `TA`     | GB/T 4728 | `power-secondary` |      2 | 400/5A             |
| `ammeter`          | 电流表 (PA)        | `PA`     | IEC 60617 | `power-secondary` |      2 | 6L2-A 400/5A       |
| `vt_secondary`     | 电压互感器 (PT/VT) | `TV`     | GB/T 4728 | `power-secondary` |      3 | JDZX10-10 10/0.1kV |
| `protection_relay` | 微机保护装置       | `PR`     | CUSTOM    | `power-secondary` |      8 | PCS-9611 线路保护  |
| `signal_isolator`  | 信号隔离器 (SI)    | `SI`     | IEC 60617 | `power-secondary` |      4 | 4–20mA 隔离        |
| `safety_relay`     | 安全继电器 (KA)    | `KA`     | IEC 60617 | `hybrid`          |      9 | 双通道急停监控     |

### 电子元件 (12)

| ID                  | 名称                  | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格         |
| ------------------- | --------------------- | -------- | --------- | ------------------ | -----: | ---------------- |
| `resistor`          | 电阻器 (R)            | `R`      | GB/T 4728 | `power-secondary`  |      2 | 1kΩ 0.25W        |
| `capacitor`         | 电容器 (C)            | `C`      | GB/T 4728 | `power-secondary`  |      2 | 100nF 50V        |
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

### 机器人系统 (14)

| ID               | 名称                | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格             |
| ---------------- | ------------------- | -------- | --------- | ------------------ | -----: | -------------------- |
| `battery_bms`    | 锂电池组 + BMS      | `BT`     | IEC 60617 | `robotics-harness` |      2 | 24V 40Ah LiFePO4     |
| `estop_button`   | 急停按钮 (E-Stop)   | `SB`     | IEC 60617 | `robotics-harness` |      2 | NC 10A 蘑菇头        |
| `dcdc_converter` | DC-DC 电源模块      | `PS`     | IEC 60617 | `robotics-harness` |      4 | 24V→12V 10A          |
| `controller_ipc` | 主控工控机 (IPC)    | `U`      | CUSTOM    | `robotics-harness` |      5 | x86 + ROS2 + CANopen |
| `servo_driver`   | 伺服驱动器          | `DRV`    | CUSTOM    | `robotics-harness` |      7 | 24V 20A CANopen      |
| `bldc_motor`     | 无刷伺服电机        | `M`      | IEC 60617 | `robotics-harness` |      3 | 400W 24V BLDC        |
| `can_terminator` | CAN 120Ω 终端电阻   | `RT`     | IEC 60617 | `robotics-harness` |      2 | 120Ω 0.25W           |
| `connector_6pin` | 6Pin 接插件/航插    | `J`      | CUSTOM    | `robotics-harness` |      6 | M12 / GX16-6P        |
| `encoder_enc`    | 光电/磁编码器       | `ENC`    | CUSTOM    | `robotics-harness` |      3 | 17-bit BiSS-C / ABZ  |
| `lidar_sensor`   | 激光雷达 / 相机     | `SEN`    | CUSTOM    | `robotics-harness` |      3 | 24V + Ethernet       |
| `can_hub`        | CAN 分线盒 (HUB)    | `HUB`    | CUSTOM    | `robotics-harness` |      6 | 4路隔离 CAN HUB      |
| `pdu_box`        | 电源分配盒 (PDU)    | `PDU`    | CUSTOM    | `robotics-harness` |      6 | 24V 60A 4路保险      |
| `teach_pendant`  | 机器人示教器 (TP)   | `TP`     | IEC 60617 | `robotics-harness` |      7 | 使能器 + 急停        |
| `safety_scanner` | 安全激光扫描仪 (SS) | `SS`     | IEC 60617 | `robotics-harness` |      7 | OSSD 双通道          |

### 端子与接地 (3)

| ID                | 名称          | 位号前缀 | 标准      | 领域     | 端口数 | 默认规格 |
| ----------------- | ------------- | -------- | --------- | -------- | -----: | -------- |
| `terminal_block`  | 端子排 (X/1D) | `X`      | IEC 60617 | `hybrid` |      5 | UK-6N    |
| `ground_symbol`   | 保护接地 (PE) | `PE`     | IEC 60617 | `hybrid` |      1 | PE       |
| `single_endpoint` | 单端点        | `EP`     | CUSTOM    | `hybrid` |      1 | —        |

### 柜内通用图元 (5)

| ID                      | 名称                  | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格         |
| ----------------------- | --------------------- | -------- | --------- | ----------------- | -----: | ---------------- |
| `functional_module`     | 通用功能模块/测控装置 | `U`      | GB/T 4728 | `power-secondary` |     16 | 通用功能模块     |
| `generic_component`     | 通用可配置元件        | `CU`     | CUSTOM    | `power-secondary` |      6 | CUSTOM COMPONENT |
| `terminal_strip`        | DIN 导轨端子排        | `X`      | GB/T 4728 | `power-secondary` |      8 | UK-2.5N 四位直通 |
| `group_box`             | 功能分组框            | `GROUP`  | CUSTOM    | `power-secondary` |      0 |                  |
| `cross_sheet_reference` | 跨图引用箭头          | `REF`    | CUSTOM    | `power-secondary` |      0 |                  |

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

## 扩展符号包（默认安装）

两个扩展包在首次打开编辑器时自动注册并持久化到 IndexedDB，符号库不再显示安装入口；扩展符号按自身规范分类展示，不计入「自定义」。

### 通用电气补充包 / General Electrical Essentials `general-electrical` (39)

补充常用低压保护、主令与报警器件、电子功率元件、电机、电源和连接件，含 1P–4P 空气开关、塑壳断路器、温控器、时控开关与功率/频率表，共 39 个紧凑符号。

| ID                   | 名称                    | 位号前缀 | 标准      | 领域              | 端口数 | 默认规格         |
| -------------------- | ----------------------- | -------- | --------- | ----------------- | -----: | ---------------- |
| `rcd_breaker`        | 漏电保护器 (RCD/RCCB)   | `QF`     | GB/T 4728 | `power-secondary` |      4 | AC230V 40A 30mA  |
| `ovp_protector`      | 过欠压保护器 (OUP)      | `OUP`    | GB/T 4728 | `power-secondary` |      4 | AC230V 160-280V  |
| `fuse_switch`        | 熔断器式隔离开关 (QF)   | `QF`     | GB/T 4728 | `power-secondary` |      2 | AC400V 63A       |
| `knife_switch`       | 刀开关 (QS)             | `QS`     | GB/T 4728 | `power-secondary` |      2 | AC400V 32A       |
| `load_break_switch`  | 负荷开关 (QL)           | `QL`     | GB/T 4728 | `power-secondary` |      2 | AC400V 63A       |
| `pushbutton_lamp`    | 带灯按钮 (S)            | `S`      | IEC 60617 | `hybrid`          |      4 | DC24V LED        |
| `reset_pushbutton`   | 复位按钮 (S)            | `S`      | IEC 60617 | `hybrid`          |      2 | 1NO              |
| `rotary_switch`      | 旋钮开关 (SA)           | `SA`     | IEC 60617 | `hybrid`          |      2 | 3-position       |
| `alarm_bell`         | 报警电铃 (HA)           | `HA`     | IEC 60617 | `hybrid`          |      2 | AC220V           |
| `alarm_siren`        | 报警警笛 (HA)           | `HA`     | IEC 60617 | `hybrid`          |      2 | DC24V 105dB      |
| `alarm_horn`         | 报警喇叭 (HA)           | `HA`     | IEC 60617 | `hybrid`          |      2 | AC220V           |
| `rectifier_bridge`   | 整流桥 (U)              | `U`      | IEC 60617 | `hybrid`          |      4 | AC24V / DC24V 2A |
| `zener_diode`        | 稳压二极管 (D)          | `D`      | IEC 60617 | `hybrid`          |      2 | 5.1V 1W          |
| `pnp_transistor`     | PNP 三极管 (V)          | `V`      | IEC 60617 | `hybrid`          |      3 | S8050            |
| `pmos_transistor`    | P 沟道 MOSFET (V)       | `V`      | IEC 60617 | `hybrid`          |      3 | -20V P-MOS       |
| `igbt`               | 绝缘栅双极晶体管 (IGBT) | `V`      | IEC 60617 | `hybrid`          |      3 | 600V 30A         |
| `scr`                | 晶闸管 (SCR)            | `V`      | IEC 60617 | `hybrid`          |      3 | 600V 20A         |
| `optocoupler`        | 光耦合器 (U)            | `U`      | IEC 60617 | `hybrid`          |      4 | PC817            |
| `triac`              | 双向可控硅 (T)          | `V`      | IEC 60617 | `hybrid`          |      3 | 600V 20A         |
| `single_phase_motor` | 单相电机 (M)            | `M`      | IEC 60617 | `hybrid`          |      2 | AC220V 0.75kW    |
| `dc_motor`           | 直流电机 (M)            | `M`      | IEC 60617 | `hybrid`          |      2 | DC24V 100W       |
| `stepper_motor`      | 步进电机 (M)            | `M`      | IEC 60617 | `hybrid`          |      4 | 2-phase 1.8A     |
| `pmsm_motor`         | 永磁同步电机 (M)        | `M`      | IEC 60617 | `hybrid`          |      3 | 3-phase 400W     |
| `generator`          | 发电机 (G)              | `G`      | IEC 60617 | `hybrid`          |      2 | AC230V 2kW       |
| `battery`            | 蓄电池 (GB)             | `GB`     | IEC 60617 | `hybrid`          |      2 | DC12V 7Ah        |
| `ups`                | 不间断电源 (UPS)        | `UPS`    | IEC 60617 | `power-secondary` |      4 | 1000VA 720W      |
| `socket`             | 电源插座 (XS)           | `XS`     | GB/T 4728 | `hybrid`          |      2 | AC250V 10A       |
| `plug`               | 电源插头 (XP)           | `XP`     | GB/T 4728 | `hybrid`          |      2 | AC250V 10A       |
| `mcb_1p`             | 1P 空气开关 (MCB)       | `QF`     | GB/T 4728 | `power-secondary` |      2 | AC230V C16 1P    |
| `mcb_2p`             | 2P 空气开关 (MCB)       | `QF`     | GB/T 4728 | `power-secondary` |      4 | AC230V C16 2P    |
| `mcb_3p`             | 3P 空气开关 (MCB)       | `QF`     | GB/T 4728 | `power-secondary` |      6 | AC400V C16 3P    |
| `mcb_4p`             | 4P 空气开关 (MCB)       | `QF`     | GB/T 4728 | `power-secondary` |      8 | AC400V C16 4P    |
| `mccb_3p`            | 3P 塑壳断路器 (MCCB)    | `QF`     | GB/T 4728 | `power-secondary` |      6 | AC400V 100A 3P   |
| `thermostat`         | 温控器 (WH)             | `WH`     | GB/T 4728 | `power-secondary` |      3 | AC230V 10A 0-100℃ |
| `time_switch`        | 时控开关 (KG)           | `KG`     | GB/T 4728 | `power-secondary` |      3 | AC230V 16A 1NO   |
| `foot_switch`        | 脚踏开关 (SF)           | `SF`     | GB/T 4728 | `power-secondary` |      2 | AC250V 10A 1NO   |
| `reversing_switch`   | 倒顺开关 (SA)           | `SA`     | GB/T 4728 | `power-secondary` |      3 | AC380V 20A 3P    |
| `wattmeter`          | 功率表 (PW)             | `PW`     | GB/T 4728 | `power-secondary` |      4 | AC450V 5A        |
| `frequency_meter`    | 频率表 (PF)             | `PF`     | GB/T 4728 | `power-secondary` |      2 | 45-65Hz          |

### 工业控制与仪表包 / Industrial Control and Instrumentation `industrial-control` (22)

补充 PLC、HMI、工业网络、机器人安全、过程仪表和电机保护符号，共 22 个紧凑符号。

| ID                     | 名称                    | 位号前缀 | 标准      | 领域               | 端口数 | 默认规格           |
| ---------------------- | ----------------------- | -------- | --------- | ------------------ | -----: | ------------------ |
| `plc_cpu`              | PLC CPU 模块            | `PLC`    | IEC 60617 | `robotics-harness` |      4 | DC24V Ethernet     |
| `plc_di`               | PLC 数字量输入模块 (DI) | `PLC`    | IEC 60617 | `robotics-harness` |      5 | DC24V 8CH          |
| `plc_do`               | PLC 数字量输出模块 (DO) | `PLC`    | IEC 60617 | `robotics-harness` |      5 | DC24V 0.5A         |
| `plc_ai`               | PLC 模拟量输入模块 (AI) | `PLC`    | IEC 60617 | `robotics-harness` |      5 | 4-20mA / 0-10V     |
| `plc_ao`               | PLC 模拟量输出模块 (AO) | `PLC`    | IEC 60617 | `robotics-harness` |      5 | 4-20mA / 0-10V     |
| `plc_comm`             | PLC 通信模块            | `PLC`    | IEC 60617 | `robotics-harness` |      4 | RS485 / Ethernet   |
| `hmi_touchscreen`      | 触摸屏人机界面 (HMI)    | `HMI`    | IEC 60617 | `robotics-harness` |      3 | 7-inch 24V         |
| `industrial_switch`    | 工业以太网交换机 (SW)   | `SW`     | IEC 60617 | `robotics-harness` |      3 | 5-port 24V         |
| `safety_light_curtain` | 安全光幕 (SLC)          | `SLC`    | IEC 60617 | `robotics-harness` |      4 | OSSD 30mm          |
| `guard_locking_switch` | 安全门锁开关 (SGS)      | `SGS`    | IEC 60617 | `robotics-harness` |      3 | 2NC + lock         |
| `stack_light`          | 三色指示灯 (HL)         | `HL`     | IEC 60617 | `robotics-harness` |      4 | R/Y/G DC24V        |
| `flow_meter`           | 流量计 (F)              | `F`      | IEC 60617 | `hybrid`           |      2 | 4-20mA 0-100L/min  |
| `level_transmitter`    | 液位变送器 (LT)         | `LT`     | IEC 60617 | `hybrid`           |      2 | 4-20mA 0-10m       |
| `pressure_transmitter` | 压力变送器 (PT)         | `PT`     | IEC 60617 | `hybrid`           |      2 | 4-20mA 0-1.6MPa    |
| `load_cell`            | 称重传感器 (LC)         | `LC`     | IEC 60617 | `hybrid`           |      4 | 3mV/V 200kg        |
| `ac_servo_motor`       | 交流伺服电机 (M)        | `M`      | IEC 60617 | `robotics-harness` |      2 | 400W 3000rpm       |
| `braking_unit`         | 制动单元 (DBU)          | `DBU`    | IEC 60617 | `robotics-harness` |      3 | DC540V 30kW        |
| `emi_filter`           | EMI 电源滤波器 (EMF)    | `EMF`    | IEC 60617 | `hybrid`           |      2 | AC250V 10A         |
| `vision_camera`        | 工业视觉相机 (CAM)      | `CAM`    | IEC 60617 | `robotics-harness` |      3 | GigE 24V           |
| `io_link_master`       | IO-Link 主站 (IOL)      | `IOL`    | IEC 60617 | `robotics-harness` |      5 | 8-port EtherNet/IP |
| `motor_protector`      | 电动机保护器 (MP)       | `MP`     | GB/T 4728 | `power-secondary`  |      6 | AC400V 0.1-60A     |
| `phase_sequence_relay` | 相序保护器 (XQ)         | `XQ`     | GB/T 4728 | `power-secondary`  |      4 | AC400V 3-phase     |

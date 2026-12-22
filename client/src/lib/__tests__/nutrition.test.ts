import { macroEnergyShares, menuCalories } from "../nutrition";

describe("macroEnergyShares", () => {
  it("makroların enerji payını 4/4/9 ile hesaplar", () => {
    // 35*4=140, 14*4=56, 25*9=225 -> toplam 421
    expect(macroEnergyShares({ calories: 420, protein: 35, carbs: 14, fat: 25 })).toEqual({
      protein: 33,
      carbs: 13,
      fat: 53,
    });
  });

  it("hepsi sıfırsa sıfır döner", () => {
    expect(macroEnergyShares({ calories: 0, protein: 0, carbs: 0, fat: 0 })).toEqual({
      protein: 0,
      carbs: 0,
      fat: 0,
    });
  });
});

describe("menuCalories", () => {
  const n = (calories: number) => ({ calories, protein: 0, carbs: 0, fat: 0 });
  it("tüm tabakların kalorisini toplar", () => {
    expect(menuCalories([n(210), n(420), n(180)])).toBe(810);
  });
  it("bir tabağın değeri yoksa toplam vermez", () => {
    expect(menuCalories([n(210), null])).toBeNull();
  });
});

(function () {
  'use strict';

  function unitWord(unit) {
    return unit === 'bunch' ? 'بسته' : 'شاخه';
  }

  function priceFor(savedPrice, unit, stemsPerBunch) {
    if (!savedPrice || !savedPrice.p) return 0;

    const savedUnit = savedPrice.per || 'stem';
    const savedBunchSize = savedPrice.size || stemsPerBunch;
    if (savedUnit === unit && (unit === 'stem' || savedBunchSize === stemsPerBunch)) {
      return savedPrice.p;
    }

    const stemPrice = savedUnit === 'bunch' ? savedPrice.p / (savedBunchSize || 1) : savedPrice.p;
    return Math.round(unit === 'bunch' ? stemPrice * stemsPerBunch : stemPrice);
  }

  function stemsOf(item) {
    return item.per === 'bunch' ? item.qty * (item.size || 1) : item.qty;
  }

  function sumItems(items) {
    return items.reduce((sum, item) => sum + item.qty * item.unit, 0);
  }

  function roundPrice(price, roundTo) {
    const increment = Number(roundTo) || 0;
    return increment ? Math.ceil(price / increment) * increment : Math.round(price);
  }

  function calculateTotals(order, roundTo) {
    const flowers = sumItems(order.flowers);
    const packs = sumItems(order.packs);
    const supplies = order.supplies.reduce((sum, item) => sum + item.unit, 0);
    const cost = flowers + packs + supplies;
    const price = cost ? roundPrice(cost * (1 + order.markup / 100), roundTo) : 0;

    return {
      fl: flowers,
      pk: packs,
      sp: supplies,
      cost,
      price,
      profit: price - cost,
      stems: order.flowers.reduce((sum, item) => sum + stemsOf(item), 0),
    };
  }

  window.JufelPricing = { unitWord, priceFor, stemsOf, calculateTotals };
})();

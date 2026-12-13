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

  function calculateTotals(order, roundTo, savedPrice) {
    const flowers = sumItems(order.flowers);
    const packs = sumItems(order.packs);
    const supplies = order.supplies.reduce((sum, item) => sum + item.unit, 0);
    const snapp = order.snapp || 0;
    const directCost = flowers + packs + supplies + snapp;
    const expense = order.expense ? (order.expense.amount ?? Math.round(directCost)) : null;
    const commissionRate = expense == null ? order.commissionRate || 0 : 0;
    const holdingRate = expense == null ? order.holdingRate || 0 : 0;
    const manual = expense == null && order.manualPrice != null;
    const holding = Math.round(directCost * holdingRate / 100);
    const preCommission = directCost + holding;
    const price = expense != null ? 0 : savedPrice ?? order.manualPrice ?? roundPrice(
      preCommission * (1 + order.markup / 100) / (1 - commissionRate / 100), roundTo
    );
    const commission = Math.round(price * commissionRate / 100);
    const cost = expense ?? (preCommission + commission);
    const profit = price - cost;

    return {
      fl: flowers,
      pk: packs,
      sp: supplies,
      snapp,
      directCost,
      commissionRate,
      commission,
      holdingRate,
      holding,
      cost,
      price,
      profit,
      margin: price > 0 ? profit / price : null,
      manual,
      expense,
      stems: order.flowers.reduce((sum, item) => sum + stemsOf(item), 0),
    };
  }

  window.JufelPricing = { unitWord, priceFor, stemsOf, calculateTotals };
})();

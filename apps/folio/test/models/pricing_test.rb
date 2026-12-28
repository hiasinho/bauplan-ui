require "test_helper"

class PricingTest < ActiveSupport::TestCase
  def price(**) = Estimate.new(payload(**)).tally

  test "fractions of a cent are rounded half up once per line" do
    estimate = price(lines: [["Card", "5", "0.085"], ["Card", "1", "0.005"], ["Card", "3", "0.0049"]], tax_rate: "0")
    assert_equal [43, 1, 1], estimate.lines.map(&:cents)
    assert_equal 45, estimate.total_cents
  end

  test "tax is worked out on the subtotal in exact decimals" do
    estimate = price(lines: [["Guide", "1200", "2.365"], ["Floor graphic", "22.75", "41.80"]], tax_rate: "8.25")
    assert_equal 283_800 + 95_095, estimate.subtotal_cents
    assert_equal 31_259, estimate.tax_cents # 31258.8375
    assert_equal 410_154, estimate.total_cents
  end

  test "0.1 and 0.2 style amounts survive the database" do
    estimate = draft(lines: [["A", "0.1", "0.7"], ["B", "12500", "0.1185"]], tax_rate: "7.125").reload
    assert_equal BigDecimal("0.1185"), estimate.lines.last.unit_price
    assert_equal 7 + 148_125, estimate.subtotal_cents
    assert_equal estimate.total_cents, Estimate.new(Worksheet.snapshot(estimate)).tally.total_cents
  end

  test "typed thousands and currency signs are read, ambiguous ones are refused" do
    line = price(lines: [["Bag", "1,250", "$0.06"]]).lines.first
    assert line.valid?
    assert_equal 7_500, line.cents
    {quantity: ["0,085", "abc", "0", "-3", "1.005", "1000001"], unit_price: ["0.00001", "-1", "1e9", "0,085"]}.each do |field, values|
      values.each do |value|
        line = Line.new(description: "Bag", quantity: 1, unit_price: 1, field => value)
        line.valid?
        assert line.errors[field].any?, "#{field} accepted #{value}"
        assert_equal value, line.public_send(:"#{field}_before_type_cast")
      end
    end
  end

  test "an approved estimate and its lines cannot be written" do
    estimate = sent
    estimate.decide!("approved", by: @odile, revision: estimate.revision)
    estimate = Estimate.find(estimate.id)
    assert_raises(ActiveRecord::ReadOnlyRecord) { estimate.update!(title: "Cheaper") }
    assert_raises(ActiveRecord::ReadOnlyRecord) { estimate.lines.first.update!(quantity: 1) }
    assert_raises(ActiveRecord::ReadOnlyRecord) { estimate.lines.first.destroy! }
    assert_raises(ActiveRecord::ReadOnlyRecord) { estimate.destroy! }
    assert_equal "Autumn programme", estimate.reload.title
  end

  test "a failed filing leaves the saved estimate alone" do
    estimate = draft
    sheet = Worksheet.start(@ines, estimate)
    sheet.keep!(payload(title: "", lines: [["New", "1", "1"]]), edition: 0)
    assert_raises(ActiveRecord::RecordInvalid) { sheet.file!(send_it: false, edition: 1) }
    assert_equal ["Programme"], estimate.reload.lines.map(&:description)
    assert_nil sheet.reload.closed_at
  end
end

require "test_helper"

class RepairTest < ActiveSupport::TestCase
  setup do
    @operator = Operator.create!(name: "Lee Park", email: "lee@example.test", password: "workbench-42", manager: true)
    @member = Member.create!(name: "Jo Birch", email: "jo@example.test")
    @tool = Tool.create!(code: "WD-101", name: "Block plane", category: "Woodworking")
  end

  test "an empty form reports the tool and the issue" do
    repair = Repair.new(tool_id: "", operator: @operator, issue: " ", opened_on: Date.current)
    assert_not repair.save
    assert_equal({tool: ["must exist"], issue: ["can't be blank"]}, repair.errors.to_hash)
  end

  test "a tool on loan, already in repair or retired cannot be sent to repair" do
    loan = Loan.create!(tool: @tool, member: @member, operator: @operator, checked_out_on: Date.current, due_on: Date.current + 7)
    repair = build_repair
    assert_not repair.save
    assert_equal ["is on loan"], repair.errors[:tool]
    assert_equal "Loose tote", repair.issue

    loan.check_in(note: nil, operator: @operator)
    assert repair.save
    second = build_repair
    assert_not second.save
    assert_equal ["is already in repair"], second.errors[:tool]

    second.define_singleton_method(:tool_can_be_repaired) { nil }
    assert_equal false, second.save
    assert_equal ["is already in repair"], second.errors[:tool]

    repair.complete(resolution: "Glued")
    @tool.reload.update!(retired: true)
    third = build_repair
    assert_not third.save
    assert_equal ["is retired"], third.errors[:tool]
  end

  test "completion needs a resolution and keeps the repair open without one" do
    repair = build_repair
    repair.save!
    [nil, "", "  "].each do |blank|
      assert_equal false, repair.complete(resolution: blank)
      assert_equal ["can't be blank"], repair.errors[:resolution]
      assert repair.open?
      assert Repair.find(repair.id).open?
    end

    resolution = "Glued & clamped <24h>\nTested on scrap"
    assert_equal true, repair.complete(resolution: resolution)
    assert_equal resolution, repair.reload.resolution
    assert_equal Date.current, repair.completed_on
    assert_empty Repair.open
    assert_equal "available", @tool.reload.status
  end

  test "a stale second completion changes nothing" do
    repair = build_repair
    repair.save!
    stale = Repair.find(repair.id)
    assert repair.complete(resolution: "Glued")
    assert_equal false, stale.complete(resolution: "Replaced")
    assert_equal ["This repair has already been completed"], stale.errors[:base]
    assert_equal "Replaced", stale.resolution
    assert_equal "Glued", repair.reload.resolution
  end

  test "completed history needs a resolution and dates in order" do
    past = build_repair(opened_on: Date.current - 9, completed_on: Date.current - 10, resolution: "Glued")
    assert_not past.valid?
    past.completed_on = Date.current - 7
    assert past.save
    assert build_repair.save
    assert_not build_repair(completed_on: Date.current).valid?
    assert_not build_repair(opened_on: Date.tomorrow).valid?
  end

  private

  def build_repair(**changes)
    Repair.new({tool_id: @tool.id, operator: @operator, issue: "Loose tote", opened_on: Date.current}.merge(changes))
  end
end

require "test_helper"

class LoanTest < ActiveSupport::TestCase
  setup do
    @operator = Operator.create!(name: "Ari Finch", email: "ari@example.test", password: "workbench-42")
    @member = Member.create!(name: "Jo Birch", email: "jo@example.test")
    @tool = Tool.create!(code: "WD-101", name: "Block plane", category: "Woodworking")
  end

  test "an empty form reports each missing choice once" do
    loan = Loan.new(tool_id: "", member_id: "", operator: @operator, checked_out_on: Date.current, due_on: "")
    assert_not loan.save
    assert_equal({tool: ["must exist"], member: ["must exist"], due_on: ["can't be blank"]}, loan.errors.to_hash)
  end

  test "dates must run forwards and checkout cannot be in the future" do
    loan = build_loan(due_on: Date.yesterday)
    assert_not loan.save
    assert_equal ["can't be before the checkout date"], loan.errors[:due_on]
    assert_equal Date.yesterday, loan.due_on
    assert build_loan(due_on: Date.current).valid?
    assert_not build_loan(checked_out_on: Date.tomorrow).valid?
    assert_not build_loan(checked_out_on: Date.current - 3, returned_on: Date.current - 4).valid?
  end

  test "a tool on loan, in repair or retired cannot be lent" do
    first = build_loan
    assert first.save
    second = build_loan
    assert_not second.save
    assert_equal ["is already on loan"], second.errors[:tool]
    assert_equal @tool.id, second.tool_id

    first.check_in(note: nil, issue: "Loose tote", operator: @operator)
    assert_not second.save
    assert_equal ["is in repair"], second.errors[:tool]

    @tool.reload.current_repair.complete(resolution: "Glued")
    @tool.update!(retired: true)
    assert_not second.save
    assert_equal ["is retired"], second.errors[:tool]

    @tool.update!(retired: false)
    assert second.save
  end

  test "suspension and retirement are read fresh, not from loaded records" do
    loan = build_loan
    loan.tool.retired?
    loan.member.suspended?
    Tool.find(@tool.id).update!(retired: true)
    Member.find(@member.id).update!(suspended: true)
    assert_not loan.save
    assert_equal ["is retired"], loan.errors[:tool]
    assert_equal ["is suspended"], loan.errors[:member]
  end

  test "the database refuses a second open loan and save reports it" do
    build_loan.save!
    second = build_loan
    assert_raises(ActiveRecord::RecordNotUnique) do
      Loan.transaction(requires_new: true) { Loan.insert!(second.attributes.except("id", "created_at", "updated_at")) }
    end
    second.define_singleton_method(:tool_can_be_lent) { nil }
    assert_equal false, second.save
    assert_equal ["is already on loan"], second.errors[:tool]
    assert second.new_record?
  end

  test "returned history can be recorded for a tool that is out again" do
    build_loan.save!
    past = build_loan(checked_out_on: Date.current - 30, due_on: Date.current - 23, returned_on: Date.current - 24)
    assert past.save
    assert_not past.update(returned_on: nil)
    assert_equal ["is already on loan"], past.errors[:tool]
  end

  test "a loan is overdue the day after it is due, until it is returned" do
    loan = build_loan(due_on: Date.current + 7)
    loan.save!
    travel_to((Date.current + 7).noon) do
      assert_not loan.overdue?
      assert_empty Loan.overdue
      assert_equal [loan], Loan.open.to_a
    end
    travel_to((Date.current + 8).noon) do
      assert loan.overdue?
      assert_equal [loan], Loan.overdue.to_a
      assert loan.check_in(note: "Late", operator: @operator)
      assert_not loan.overdue?
      assert_empty Loan.overdue
      assert_empty Loan.open
    end
  end

  test "a plain return keeps the note, opens no repair and frees the tool" do
    loan = build_loan
    loan.save!
    note = "Handle & grip <fine>\nWiped down"
    assert_no_difference("Repair.count") { assert_equal true, loan.check_in(note: note, operator: @operator) }
    assert_equal note, loan.reload.return_note
    assert_equal Date.current, loan.returned_on
    assert build_loan.save
  end

  test "a damaged return opens a repair in the name of whoever took it in" do
    loan = build_loan
    loan.save!
    receiver = Operator.create!(name: "Lee Park", email: "lee@example.test", password: "workbench-42")
    assert_difference("Repair.count") do
      assert_equal true, loan.check_in(note: "Dropped", issue: "Cracked handle", operator: receiver)
    end
    repair = @tool.reload.current_repair
    assert_equal ["Cracked handle", receiver, Date.current], [repair.issue, repair.operator, repair.opened_on]
    assert_equal @operator, loan.reload.operator
  end

  test "a blank issue rejects the return and keeps what was typed" do
    loan = build_loan
    loan.save!
    assert_no_difference("Repair.count") do
      assert_equal false, loan.check_in(note: "Dropped", issue: "  ", operator: @operator)
    end
    assert_equal ["can't be blank"], loan.errors[:issue]
    assert_equal ["Dropped", "  "], [loan.return_note, loan.issue]
    assert loan.open?
    assert_nil Loan.find(loan.id).returned_on
    assert_nil Loan.find(loan.id).return_note

    assert loan.check_in(note: "Dropped", issue: "Cracked handle", operator: @operator)
    assert_empty loan.errors
  end

  test "a repair that cannot be saved undoes the return" do
    loan = build_loan
    loan.save!
    assert_no_difference("Repair.count") do
      Loan.transaction { assert_equal false, loan.check_in(note: "Dropped", issue: "Cracked handle", operator: nil) }
    end
    assert_equal ["Operator must exist"], loan.errors[:base]
    assert_equal "Dropped", loan.return_note
    assert loan.open?
    assert Loan.find(loan.id).open?
    assert_equal "on_loan", @tool.reload.status
    assert loan.check_in(note: "Dropped", issue: "Cracked handle", operator: @operator)
    assert_equal "Dropped", loan.reload.return_note
  end

  test "a stale second return changes nothing" do
    loan = build_loan
    loan.save!
    stale = Loan.find(loan.id)
    assert loan.check_in(note: "First", operator: @operator)
    assert_no_difference("Repair.count") do
      assert_equal false, stale.check_in(note: "Second", issue: "Cracked handle", operator: @operator)
    end
    assert_equal ["This loan has already been returned"], stale.errors[:base]
    assert_equal "Second", stale.return_note
    assert_equal "First", loan.reload.return_note
  end

  private

  def build_loan(**changes)
    Loan.new({tool_id: @tool.id, member_id: @member.id, operator: @operator,
              checked_out_on: Date.current, due_on: Date.current + 7}.merge(changes))
  end
end

# Separate connections race for one tool, so these commit for real and clean up.
class LoanConcurrencyTest < ActiveSupport::TestCase
  self.use_transactional_tests = false

  setup do
    clean
    @operator = Operator.create!(name: "Ari Finch", email: "ari@example.test", password: "workbench-42")
    @member = Member.create!(name: "Jo Birch", email: "jo@example.test")
    @tool = Tool.create!(code: "WD-101", name: "Block plane", category: "Woodworking")
  end

  teardown { clean }

  test "only one of several simultaneous checkouts wins" do
    results = race(4) { new_loan.save }
    assert_equal [false, false, false, true], results.sort_by(&:to_s)
    assert_equal 1, Loan.open.count
  end

  test "a checkout and a repair cannot both claim the tool" do
    5.times do
      results = race(2) { |i| i.zero? ? new_loan.save : new_repair.save }
      assert_equal 1, results.count(true)
      assert_equal 1, Loan.open.count + Repair.open.count
      [Loan, Repair].each(&:delete_all)
    end
  end

  test "a checkout cannot cross a suspension or a retirement" do
    [[Member, @member, :suspended], [Tool, @tool, :retired]].each do |model, record, flag|
      5.times do
        results = race(2) { |i| i.zero? ? new_loan.save : model.find(record.id).update(flag => true) }
        assert_equal 1, results.count(true)
        assert_not_equal Loan.open.exists?, model.find(record.id).public_send(flag)
        Loan.delete_all
        model.find(record.id).update!(flag => false)
      end
    end
  end

  test "simultaneous damaged returns open one repair" do
    loan = new_loan
    loan.save!
    results = race(3) { Loan.find(loan.id).check_in(note: "Dropped", issue: "Cracked handle", operator: @operator) }
    assert_equal 1, results.count(true)
    assert_equal 1, Repair.count
  end

  private

  def new_loan
    Loan.new(tool_id: @tool.id, member_id: @member.id, operator_id: @operator.id,
             checked_out_on: Date.current, due_on: Date.current + 7)
  end

  def new_repair
    Repair.new(tool_id: @tool.id, operator_id: @operator.id, issue: "Loose tote", opened_on: Date.current)
  end

  def race(count)
    gate = Queue.new
    threads = Array.new(count) do |i|
      Thread.new do
        gate.pop
        ActiveRecord::Base.connection_pool.with_connection { yield i }
      end
    end
    count.times { gate << true }
    threads.map(&:value)
  end

  def clean
    [Repair, Loan, Tool, Member, Operator].each(&:delete_all)
  end
end

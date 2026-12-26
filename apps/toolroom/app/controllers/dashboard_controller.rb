# frozen_string_literal: true

# The front desk: who to chase, what is due back and what is on the bench.
class DashboardController < ApplicationController
  LIST_LIMIT = 8
  REPAIR_LIMIT = 6
  DAYS_AHEAD = 7

  def show
    @open_count = Loan.open.count
    @overdue_count = Loan.overdue.count
    @due_today_count = Loan.open.where(due_on: Date.current).count
    @repair_count = Repair.open.count

    @overdue = due_first(Loan.overdue)
    @upcoming = due_first(Loan.open.where(due_on: Date.current..(Date.current + DAYS_AHEAD)))
    @repairs = Repair.open.includes(:tool).order(:opened_on, :id).limit(REPAIR_LIMIT).to_a

    @has_tools = Tool.exists?
    @has_members = Member.exists?
  end

  private

  def due_first(loans)
    loans.includes(:tool, :member).order(:due_on, :id).limit(LIST_LIMIT).to_a
  end
end

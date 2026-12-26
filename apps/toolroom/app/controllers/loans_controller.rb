class LoansController < ApplicationController
  VIEWS = %w[open today overdue returned].freeze
  PER_PAGE = 25
  LOAN_DAYS = 14

  before_action :set_loan, only: %i[show check_in close]
  before_action :require_open_loan, only: %i[check_in close]

  def index
    @view = VIEWS.include?(params[:view]) ? params[:view] : "open"
    @query = params[:q].to_s.delete("\0").squish.first(100)

    matches = search(@query)
    scopes = {
      "open" => matches.merge(Loan.open).order(:due_on, :id),
      "today" => matches.merge(Loan.due_today).order(:id),
      "overdue" => matches.merge(Loan.overdue).order(:due_on, :id),
      "returned" => matches.where.not(returned_on: nil).order(returned_on: :desc, id: :desc)
    }
    @counts = scopes.transform_values(&:count)
    @pages = [@counts[@view].fdiv(PER_PAGE).ceil, 1].max
    @page = params[:page].to_s.to_i.clamp(1, @pages)
    @loans = scopes[@view].preload(:tool, :member).offset((@page - 1) * PER_PAGE).limit(PER_PAGE)
  end

  def show
  end

  def new
    requested_tool = Tool.find_by(id: params[:tool_id].to_s) if params[:tool_id].present?
    requested_member = Member.find_by(id: params[:member_id].to_s) if params[:member_id].present?

    # Only preselect what can be lent. The view explains anything left out.
    @unavailable_tool = requested_tool unless requested_tool.nil? || requested_tool.status == "available"
    @suspended_member = requested_member if requested_member&.suspended?

    @loan = build_loan(
      tool_id: (requested_tool&.id unless @unavailable_tool),
      member_id: (requested_member&.id unless @suspended_member),
      due_on: Date.current + LOAN_DAYS
    )
    load_choices
  end

  def create
    @loan = build_loan(params.expect(loan: %i[tool_id member_id due_on]))

    if @loan.save
      redirect_to loan_path(@loan), status: :see_other,
        notice: "#{@loan.tool.name} checked out to #{@loan.member.name}. Due #{helpers.day(@loan.due_on)}."
    else
      load_choices
      render :new, status: :unprocessable_content
    end
  end

  def check_in
    @return_note = ""
    @needs_repair = false
    @issue = ""
  end

  def close
    input = params.expect(loan: %i[return_note needs_repair issue])
    @return_note = input[:return_note].to_s
    @needs_repair = input[:needs_repair] == "1"
    @issue = input[:issue].to_s

    # Without JavaScript an issue can arrive with the box unticked. Ignore it.
    if @loan.check_in(note: @return_note, issue: (@issue if @needs_repair), operator: current_operator)
      outcome = @needs_repair ? "returned and sent to repair" : "returned"
      redirect_to loans_path, status: :see_other, notice: "#{@loan.tool.name} #{outcome}."
    else
      render :check_in, status: :unprocessable_content
    end
  end

  private

  def set_loan
    @loan = Loan.preload(:tool, :member, :operator).find(params[:id])
  end

  def require_open_loan
    return if @loan.returned_on.nil?

    redirect_to loan_path(@loan), status: :see_other, alert: "This tool has already been returned."
  end

  def build_loan(attributes)
    Loan.new(operator: current_operator, checked_out_on: Date.current, **attributes.to_h.symbolize_keys)
  end

  def load_choices
    @tools = Tool.available.order(:code).to_a
    @members = Member.active.order(:name, :email).to_a
  end

  # Every word must match the tool or the member, so "drill maya" works.
  def search(query)
    columns = [Tool.arel_table[:name], Tool.arel_table[:code], Member.arel_table[:name]]

    query.split.reduce(Loan.joins(:tool, :member)) do |loans, word|
      pattern = "%#{Loan.sanitize_sql_like(word)}%"
      loans.where(columns.map { |column| column.matches(pattern, "\\") }.reduce(:or))
    end
  end
end

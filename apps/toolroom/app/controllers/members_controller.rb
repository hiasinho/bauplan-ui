class MembersController < ApplicationController
  before_action :set_member, only: %i[show edit update]

  def index
    @query = params[:q].to_s.strip
    @view = params[:view].to_s.presence_in(%w[active suspended])

    members = case @view
              when "active" then Member.active
              when "suspended" then Member.where(suspended: true)
              else Member.all
              end
    if @query.present?
      pattern = "%#{Member.sanitize_sql_like(@query)}%"
      members = members.where(<<~SQL.squish, pattern: pattern)
        members.name LIKE :pattern ESCAPE '\\'
        OR members.email LIKE :pattern ESCAPE '\\'
        OR members.phone LIKE :pattern ESCAPE '\\'
      SQL
    end
    @members = members.order(:name, :id).to_a

    ids = @members.map(&:id)
    @open_counts = Loan.open.where(member_id: ids).group(:member_id).count
    @overdue_counts = Loan.overdue.where(member_id: ids).group(:member_id).count
  end

  def show
    loans = @member.loans.includes(:tool).order(checked_out_on: :desc, id: :desc).to_a
    @returned_loans, @open_loans = loans.partition(&:returned_on)
    @open_loans.sort_by! { |loan| [loan.due_on, loan.id] }
    @overdue_loans = @open_loans.select(&:overdue?)
  end

  def new
    @member = Member.new
  end

  def create
    @member = Member.new(member_params)
    if @member.save
      redirect_to @member, notice: "Member added.", status: :see_other
    else
      render :new, status: 422
    end
  end

  def edit
  end

  def update
    if @member.update(member_params)
      redirect_to @member, notice: "Changes saved.", status: :see_other
    else
      render :edit, status: 422
    end
  end

  private

  def set_member
    @member = Member.find(params[:id])
  end

  # Only managers may change suspension; the field is silently dropped for others.
  def member_params
    permitted = params.expect(member: %i[name email phone notes suspended])
    current_operator.manager? ? permitted : permitted.except(:suspended)
  end
end

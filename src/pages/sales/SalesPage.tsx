/* eslint-disable react-hooks/set-state-in-effect */
import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../config/supabase'
import { useAuth } from '../../context/AuthContext'
import {
  Plus, Edit2, Trash2, FileText, UserPlus, Printer, DollarSign,
  ShoppingCart, Users, TrendingUp, BarChart3, PieChart as PieIcon,
  Clock, Award
} from 'lucide-react'
import {
  PieChart as RechartsPie, Pie, Cell, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  LineChart, Line
} from 'recharts'
import AddCustomerModal from '../../components/AddCustomerModal'
import PaymentReceiptModal from '../../components/PaymentReceiptModal'

interface Customer {
  id: string
  name: string
  company: string | null
  email: string | null
  phone?: string | null
  status?: string
}

interface SalesOrder {
  id: string
  order_number: string
  customer_id: string
  product: string
  quantity: number
  unit_price: number
  total_amount: number
  status: string
  order_date: string
  driver_name: string | null
  vehicle_plate_no: string | null
  quantity_unit: string | null
  payment_status?: string
  customers?: {
    name: string
    company: string | null
    email: string | null
  }
}

interface InventoryItem {
  id: string
  item_name: string
  quantity: number
  unit: string
  category: string
  location?: string
  created_at?: string
}

interface Payment {
  id: string
  order_id: string
  customer_id: string
  receipt_number: string
  payment_method: string
  amount_paid: number
  notes: string | null
  created_at: string
  customers?: { name: string; company: string | null }
}

type View = 'dashboard' | 'orders' | 'customers' | 'invoices' | 'gatepasses' | 'payments'

const SalesPage = () => {
  const { userRole } = useAuth()
  const canModifyOrders = userRole === 'sales' 

  // ✅ Read-only: the sidebar drives navigation by changing the URL (?view=...)
  const [searchParams] = useSearchParams()
  const view = (searchParams.get('view') as View) || 'dashboard'

  const [orders, setOrders] = useState<SalesOrder[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [loading, setLoading] = useState(true)
  const [isCreating, setIsCreating] = useState(false)
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false)
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null)
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null)

  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)

  // Order form state
  const [customerId, setCustomerId] = useState('')
  const [product, setProduct] = useState('')
  const [quantity, setQuantity] = useState('')
  const [unitPrice, setUnitPrice] = useState('')
  const [orderDate, setOrderDate] = useState(new Date().toISOString().split('T')[0])
  const [status, setStatus] = useState('pending')
  const [driverName, setDriverName] = useState('')
  const [vehiclePlateNo, setVehiclePlateNo] = useState('')
  const [quantityUnit, setQuantityUnit] = useState('Boxes')
  const [stockError, setStockError] = useState('')

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const { data: ordersData } = await supabase
        .from('sales_orders')
        .select('*, customers:customer_id(name, company, email)')
        .order('order_date', { ascending: false })

      const { data: customersData } = await supabase
        .from('customers')
        .select('*')
        .order('name')

      const { data: inventoryData } = await supabase
        .from('inventory')
        .select('id, item_name, quantity, unit, category, location, created_at')
        .order('item_name', { ascending: true })

      const { data: paymentsData } = await supabase
        .from('payments')
        .select('*, customers:customer_id(name, company)')
        .order('created_at', { ascending: false })
        .limit(50)

      if (ordersData) setOrders(ordersData)
      if (customersData) setCustomers(customersData)
      if (inventoryData) setInventory(inventoryData)
      if (paymentsData) setPayments(paymentsData)
    } catch (error) {
      console.error('Error fetching data:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  const getTotalAvailableQuantity = useCallback((productName: string) => {
    const matchingItems = inventory.filter(item =>
      item.item_name.toLowerCase().trim() === productName.toLowerCase().trim()
    )
    return matchingItems.reduce((sum, item) => sum + item.quantity, 0)
  }, [inventory])

  useEffect(() => {
    const checkStock = async () => {
      if (!product) { setStockError(''); return }
      const totalAvailable = getTotalAvailableQuantity(product)
      if (totalAvailable === 0) {
        setStockError('Product not found in inventory. Please check spelling.')
      } else {
        const qty = parseFloat(quantity)
        if (!isNaN(qty) && qty > totalAvailable) {
          setStockError(`Insufficient stock! Only ${totalAvailable} ${quantityUnit} available in total.`)
        } else {
          setStockError('')
          const firstMatch = inventory.find(item =>
            item.item_name.toLowerCase().trim() === product.toLowerCase().trim()
          )
          if (firstMatch?.unit) setQuantityUnit(firstMatch.unit)
        }
      }
    }
    const timer = setTimeout(() => { checkStock() }, 500)
    return () => clearTimeout(timer)
  }, [product, quantity, inventory, quantityUnit, getTotalAvailableQuantity])

  const generateOrderNumber = async () => {
    const today = new Date()
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')

    const { data: todayOrders } = await supabase
      .from('sales_orders')
      .select('order_number')
      .gte('order_date', `${year}-${month}-${day}`)
      .lt('order_date', `${year}-${month}-${day}T23:59:59.999Z`)

    let orderNumber = ''
    let isUnique = false
    let attempts = 0

    while (!isUnique && attempts < 10) {
      const orderCount = (todayOrders?.length || 0) + 1 + attempts
      const sequentialNum = String(orderCount).padStart(4, '0')
      orderNumber = `ORD-${year}-${month}-${day}-${sequentialNum}`
      const { data: existing } = await supabase
        .from('sales_orders')
        .select('id')
        .eq('order_number', orderNumber)
        .single()
      if (!existing) isUnique = true
      else attempts++
    }

    if (!isUnique) {
      const timestamp = Date.now().toString().slice(-6)
      orderNumber = `ORD-${year}-${month}-${day}-${timestamp}`
    }
    return orderNumber
  }

  const resetForm = () => {
    setCustomerId('')
    setProduct('')
    setQuantity('')
    setUnitPrice('')
    setOrderDate(new Date().toISOString().split('T')[0])
    setStatus('pending')
    setDriverName('')
    setVehiclePlateNo('')
    setQuantityUnit('Boxes')
    setEditingOrder(null)
    setIsCreating(false)
    setStockError('')
  }

  const deductInventory = async (productName: string, quantityToDeduct: number) => {
    try {
      const { data: items, error: fetchError } = await supabase
        .from('inventory')
        .select('id, item_name, quantity')
        .ilike('item_name', productName)
        .gt('quantity', 0)
        .order('created_at', { ascending: true })

      if (fetchError) throw fetchError
      if (!items || items.length === 0) return

      let remainingToDeduct = quantityToDeduct
      for (const item of items) {
        if (remainingToDeduct <= 0) break
        const deductAmount = Math.min(item.quantity, remainingToDeduct)
        const newQuantity = item.quantity - deductAmount
        const { error: updateError } = await supabase
          .from('inventory')
          .update({ quantity: newQuantity, updated_at: new Date().toISOString() })
          .eq('id', item.id)
        if (updateError) throw updateError
        remainingToDeduct -= deductAmount
      }
    } catch (error) {
      console.error('Failed to deduct inventory:', error)
      throw error
    }
  }

  const addInventoryBack = async (productName: string, quantityToAdd: number) => {
    try {
      const { data: items } = await supabase
        .from('inventory')
        .select('id, item_name, quantity')
        .ilike('item_name', productName)
        .order('created_at', { ascending: true })

      if (!items || items.length === 0) return
      const firstItem = items[0]
      const newQuantity = firstItem.quantity + quantityToAdd
      const { error } = await supabase
        .from('inventory')
        .update({ quantity: newQuantity, updated_at: new Date().toISOString() })
        .eq('id', firstItem.id)
      if (error) throw error
    } catch (error) {
      console.error('Failed to add inventory back:', error)
    }
  }

  const handleCreateOrder = async () => {
    if (!customerId || !product || !quantity || !unitPrice) {
      alert('Please fill in all required fields')
      return
    }
    if (stockError) { alert('Cannot create order: ' + stockError); return }

    const totalAmount = parseFloat(quantity) * parseFloat(unitPrice)
    const orderQuantity = parseFloat(quantity)
    const orderNumber = await generateOrderNumber()

    try {
      const { error: orderError } = await supabase.from('sales_orders').insert({
        order_number: orderNumber,
        customer_id: customerId,
        product,
        quantity: orderQuantity,
        unit_price: parseFloat(unitPrice),
        total_amount: totalAmount,
        order_date: orderDate,
        status,
        driver_name: driverName || null,
        vehicle_plate_no: vehiclePlateNo || null,
        quantity_unit: quantityUnit
      })
      if (orderError) throw orderError

      if (status === 'completed') await deductInventory(product, orderQuantity)

      alert(`Order ${orderNumber} created successfully!`)
      resetForm()
      await fetchData()
    } catch (error) {
      alert('Error creating order: ' + (error as Error).message)
    }
  }

  const handleUpdateOrder = async () => {
    if (!editingOrder) return
    const totalAmount = parseFloat(quantity) * parseFloat(unitPrice)
    const newQuantity = parseFloat(quantity)
    const oldQuantity = editingOrder.quantity
    const quantityDifference = newQuantity - oldQuantity

    try {
      const { error: orderError } = await supabase
        .from('sales_orders')
        .update({
          customer_id: customerId, product, quantity: newQuantity,
          unit_price: parseFloat(unitPrice), total_amount: totalAmount,
          order_date: orderDate, status,
          driver_name: driverName || null, vehicle_plate_no: vehiclePlateNo || null,
          quantity_unit: quantityUnit
        })
        .eq('id', editingOrder.id)
      if (orderError) throw orderError

      if (status === 'completed') {
        if (editingOrder.status === 'completed') {
          if (quantityDifference > 0) await deductInventory(product, quantityDifference)
          else if (quantityDifference < 0) await addInventoryBack(product, Math.abs(quantityDifference))
        } else {
          await deductInventory(product, newQuantity)
        }
      } else if (editingOrder.status === 'completed' && status !== 'completed') {
        await addInventoryBack(product, oldQuantity)
      }

      alert('Order updated successfully!')
      resetForm()
      await fetchData()
    } catch (error) {
      alert('Error updating order: ' + (error as Error).message)
    }
  }

  const handleDeleteOrder = async (id: string) => {
    try {
      const { data: order } = await supabase
        .from('sales_orders')
        .select('product, quantity, status')
        .eq('id', id)
        .single()

      const { error } = await supabase.from('sales_orders').delete().eq('id', id)
      if (error) throw error

      if (order && order.status === 'completed') {
        await addInventoryBack(order.product, order.quantity)
      }

      setDeleteConfirmId(null)
      await fetchData()
    } catch (error) {
      alert('Error deleting order: ' + (error as Error).message)
    }
  }

  const handleEditOrder = (order: SalesOrder) => {
    setEditingOrder(order)
    setCustomerId(order.customer_id)
    setProduct(order.product)
    setQuantity(order.quantity.toString())
    setUnitPrice(order.unit_price.toString())
    setOrderDate(order.order_date)
    setStatus(order.status)
    setDriverName(order.driver_name || '')
    setVehiclePlateNo(order.vehicle_plate_no || '')
    setQuantityUnit(order.quantity_unit || 'Boxes')
    setIsCreating(true)
  }

  const handleRecordPayment = (orderId: string) => {
    setSelectedOrderId(orderId)
    setPaymentModalOpen(true)
  }

  const downloadInvoice = (order: SalesOrder) => {
    const taxRate = 0.15
    const subtotal = order.total_amount
    const taxAmount = subtotal * taxRate
    const totalWithTax = subtotal + taxAmount

    const csvContent = [
      ['INVOICE'], [''], ['YIZUTA Food Complex'], ['Dire Dawa, Ethiopia'], [''],
      ['Invoice Number:', `INV-${order.order_number}`], ['Order Number:', order.order_number],
      ['Issue Date:', new Date().toLocaleDateString()], ['Order Date:', order.order_date], [''],
      ['BILL TO:'], ['Customer:', order.customers?.name || 'N/A'], ['Company:', order.customers?.company || 'N/A'],
      ['Email:', order.customers?.email || 'N/A'], [''], ['DELIVERY DETAILS:'],
      ['Driver Name:', order.driver_name || 'N/A'], ['Vehicle Plate:', order.vehicle_plate_no || 'N/A'], [''],
      ['ITEMS:'], ['Description', 'Quantity', 'Unit', 'Unit Price (ETB)', 'Total (ETB)'],
      [order.product, order.quantity.toString(), order.quantity_unit || 'Boxes', order.unit_price.toFixed(2), order.total_amount.toFixed(2)], [''],
      ['SUMMARY:'], ['Subtotal:', '', '', '', subtotal.toFixed(2)], ['VAT (15%):', '', '', '', taxAmount.toFixed(2)],
      ['TOTAL AMOUNT:', '', '', '', totalWithTax.toFixed(2)], [''], ['Status:', order.status.toUpperCase()], [''],
      ['Thank you for your business!'], ['This is a computer-generated invoice.']
    ].map(row => row.join(',')).join('\n')

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement('a')
    link.setAttribute('href', URL.createObjectURL(blob))
    link.setAttribute('download', `Invoice_${order.order_number}_${order.order_date}.csv`)
    link.style.visibility = 'hidden'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const handleGenerateGatePass = (order: SalesOrder) => {
    const printWindow = window.open('', '_blank')
    if (!printWindow) { alert('Please allow popups to print the gate pass'); return }

    const currentDate = new Date().toLocaleDateString()
    const productLocation = inventory.find(i => i.item_name.toLowerCase() === order.product.toLowerCase())?.location || 'Main Warehouse'

    const gatePassHTML = `
      <!DOCTYPE html>
      <html lang="en">
        <head>
          <title>Gate Pass - ${order.order_number}</title>
          <style>
            body { font-family: 'Times New Roman', serif; margin: 0; padding: 20px; }
            .gate-pass-container { max-width: 800px; margin: 0 auto; padding: 40px; background: white; }
            .header { display: flex; justify-content: space-between; border: 2px solid #000; padding: 15px; margin-bottom: 20px; }
            .logo-section h1 { margin: 0; font-size: 24px; font-weight: bold; }
            .logo-section p { margin: 5px 0 0 0; font-size: 14px; }
            .info-table { width: 50%; border-collapse: collapse; }
            .info-table td { padding: 3px; font-size: 12px; }
            .transport-info { display: flex; justify-content: space-between; margin-bottom: 20px; padding: 10px; border: 1px solid #000; }
            .transport-info .col { width: 48%; }
            .transport-info p { margin: 5px 0; font-size: 14px; }
            .goods-table { width: 100%; border-collapse: collapse; margin: 20px 0; }
            .goods-table th, .goods-table td { border: 1px solid black; padding: 8px; text-align: left; font-size: 14px; }
            .goods-table th { background-color: #f0f0f0; font-weight: bold; }
            .signatures { display: flex; justify-content: space-between; margin-top: 50px; margin-bottom: 30px; }
            .sig-box { width: 30%; border: 1px solid #000; padding: 10px; text-align: center; }
            .sig-box p { margin: 5px 0; font-size: 12px; }
            .gate-section { border: 2px dashed black; padding: 15px; margin-top: 30px; }
            .gate-section h3 { margin: 0 0 15px 0; font-size: 14px; text-transform: uppercase; }
            .gate-grid { display: flex; justify-content: space-between; }
            .gate-grid div { width: 48%; }
            .gate-grid p { margin: 8px 0; font-size: 12px; }
            .no-print { margin-top: 20px; text-align: center; }
            .no-print button { padding: 10px 20px; font-size: 16px; cursor: pointer; margin: 0 10px; }
            @media print { body { margin: 0; padding: 0; } .no-print { display: none; } }
          </style>
        </head>
        <body>
          <div class="gate-pass-container">
            <div class="header">
              <div class="logo-section"><h1>YIZUTA Food Complex</h1><p>Management System</p></div>
              <div class="doc-info">
                <table class="info-table"><tbody>
                  <tr><td><strong>Document Title:</strong></td><td>DELIVERY NOTE & GATE PASS</td></tr>
                  <tr><td><strong>Document No:</strong></td><td>GP-${order.order_number}</td></tr>
                  <tr><td><strong>Date:</strong></td><td>${currentDate}</td></tr>
                  <tr><td><strong>Page No:</strong></td><td>1 of 1</td></tr>
                </tbody></table>
              </div>
            </div>
            <div class="transport-info">
              <div class="col">
                <p><strong>Customer:</strong> ${order.customers?.name || 'N/A'}</p>
                <p><strong>Address:</strong> ${order.customers?.company || 'N/A'}</p>
                <p><strong>Sales Order No:</strong> ${order.order_number}</p>
              </div>
              <div class="col">
                <p><strong>Driver Name:</strong> ${order.driver_name || '________________'}</p>
                <p><strong>Vehicle Plate No:</strong> ${order.vehicle_plate_no || '________________'}</p>
                <p><strong>Mode of Transport:</strong> Road / Truck</p>
              </div>
            </div>
            <h3>Please release the following goods:</h3>
            <table class="goods-table">
              <thead><tr>
                <th>S.No</th><th>Category</th><th>Product Name</th><th>Quantity</th><th>Unit</th><th>Location</th>
              </tr></thead>
              <tbody><tr>
                <td>1</td><td>Finished Good</td><td>${order.product}</td>
                <td>${order.quantity}</td><td>${order.quantity_unit || 'Boxes'}</td><td>${productLocation}</td>
              </tr></tbody>
            </table>
            <div class="signatures">
              <div class="sig-box"><p><strong>Prepared By (Sales):</strong></p><br/><p>Sign: __________________</p><p>Date: ${currentDate}</p></div>
              <div class="sig-box"><p><strong>Issued By (Warehouse):</strong></p><br/><p>Sign: __________________</p><p>Date: ${currentDate}</p></div>
              <div class="sig-box"><p><strong>Received By (Driver):</strong></p><br/><p>Sign: __________________</p><p>Date: ${currentDate}</p></div>
            </div>
            <div class="gate-section">
              <h3>FOR GATE KEEPER USE ONLY</h3>
              <div class="gate-grid">
                <div><p><strong>Check In Time:</strong> ________________</p><p><strong>Check Out Time:</strong> ________________</p></div>
                <div><p><strong>Gate Keeper Sign:</strong> __________________</p><p><strong>Security Stamp:</strong></p></div>
              </div>
            </div>
          </div>
          <div class="no-print">
            <button onclick="window.print()">Print Gate Pass</button>
            <button onclick="window.close()">Close</button>
          </div>
          <script>window.onload = function() { window.print(); }</script>
        </body>
      </html>
    `
    printWindow.document.write(gatePassHTML)
    printWindow.document.close()
  }

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('en-ET', { style: 'currency', currency: 'ETB' }).format(amount)

  const getStatusBadge = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'bg-yellow-100 text-yellow-700',
      processing: 'bg-blue-100 text-blue-700',
      completed: 'bg-green-100 text-green-700',
      cancelled: 'bg-red-100 text-red-700'
    }
    return colors[status] || 'bg-gray-100 text-gray-700'
  }

  // ✅ Dashboard calculations
  const totalRevenue = orders.reduce((sum, o) => sum + o.total_amount, 0)
  const completedOrders = orders.filter(o => o.status === 'completed')
  const totalCompletedRevenue = completedOrders.reduce((sum, o) => sum + o.total_amount, 0)
  const avgOrderValue = orders.length > 0 ? totalRevenue / orders.length : 0

  // ✅ Plain consts (no useMemo) → fixes preserve-manual-memoization
  const revenueByProduct = (() => {
    const map = new Map<string, number>()
    completedOrders.forEach(o => { map.set(o.product, (map.get(o.product) || 0) + o.total_amount) })
    return Array.from(map.entries()).map(([name, value]) => ({ name, value: Math.round(value) }))
  })()

  const orderStatusData = (() => {
    const counts: Record<string, number> = {}
    orders.forEach(o => { counts[o.status] = (counts[o.status] || 0) + 1 })
    const colorMap: Record<string, string> = {
      pending: '#f59e0b', processing: '#3b82f6', completed: '#10b981', cancelled: '#ef4444'
    }
    return Object.entries(counts).map(([name, value]) => ({
      name: name.charAt(0).toUpperCase() + name.slice(1), value, color: colorMap[name] || '#6b7280'
    }))
  })()

  const salesTrendData = [...orders].slice(0, 10).reverse().map(o => ({
    name: o.order_number.split('-').pop() || o.order_number,
    revenue: o.total_amount
  }))

  const renderDashboard = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><Users className="w-10 h-10 text-blue-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Total Customers</p>
          <p className="text-2xl font-bold text-gray-900">{customers.length}</p>
        </div>
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><ShoppingCart className="w-10 h-10 text-green-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Total Orders</p>
          <p className="text-2xl font-bold text-gray-900">{orders.length}</p>
        </div>
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><TrendingUp className="w-10 h-10 text-purple-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Total Revenue</p>
          <p className="text-2xl font-bold text-gray-900">{formatCurrency(totalCompletedRevenue)}</p>
        </div>
        <div className="p-6 bg-white border border-gray-200 rounded-xl">
          <div className="flex items-center justify-between mb-3"><Award className="w-10 h-10 text-orange-600" aria-hidden="true" /></div>
          <p className="text-sm text-gray-500">Avg Order Value</p>
          <p className="text-2xl font-bold text-gray-900">{formatCurrency(avgOrderValue)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6"><BarChart3 className="w-5 h-5 text-blue-600" /><h3 className="text-lg font-semibold text-gray-900">Revenue by Product</h3></div>
          {revenueByProduct.length === 0 ? <p className="text-gray-500 text-center py-8">No completed orders</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenueByProduct}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis />
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Bar dataKey="value" fill="#3b82f6" name="Revenue (ETB)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6"><PieIcon className="w-5 h-5 text-green-600" /><h3 className="text-lg font-semibold text-gray-900">Order Status</h3></div>
          {orderStatusData.length === 0 ? <p className="text-gray-500 text-center py-8">No orders</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPie>
                  <Pie data={orderStatusData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={5} dataKey="value">
                    {orderStatusData.map((entry, index) => <Cell key={`cell-${index}`} fill={entry.color} />)}
                  </Pie>
                  <Tooltip />
                </RechartsPie>
              </ResponsiveContainer>
              <div className="flex justify-center gap-4 mt-2">
                {orderStatusData.map((item, index) => (
                  <div key={index} className="flex items-center gap-1">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                    <span className="text-xs text-gray-600">{item.name}: {item.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-6"><TrendingUp className="w-5 h-5 text-purple-600" /><h3 className="text-lg font-semibold text-gray-900">Sales Trend</h3></div>
          {salesTrendData.length === 0 ? <p className="text-gray-500 text-center py-8">No sales data</p> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={salesTrendData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis />
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Line type="monotone" dataKey="revenue" stroke="#8b5cf6" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4"><Clock className="w-5 h-5 text-blue-600" /><h3 className="text-lg font-semibold text-gray-900">Recent Orders</h3></div>
          <div className="space-y-3">
            {orders.slice(0, 5).map(order => (
              <div key={order.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-gray-900">{order.order_number}</p>
                  <p className="text-xs text-gray-500">{order.customers?.name || 'N/A'} • {order.product}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-gray-900">{formatCurrency(order.total_amount)}</p>
                  <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${getStatusBadge(order.status)}`}>{order.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-4"><Users className="w-5 h-5 text-green-600" /><h3 className="text-lg font-semibold text-gray-900">Top Customers</h3></div>
          <div className="space-y-3">
            {customers.slice(0, 5).map(customer => {
              const customerOrders = orders.filter(o => o.customer_id === customer.id && o.status === 'completed')
              const totalSpent = customerOrders.reduce((sum, o) => sum + o.total_amount, 0)
              return (
                <div key={customer.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white font-semibold text-sm">{customer.name.charAt(0).toUpperCase()}</div>
                    <div>
                      <p className="text-sm font-medium text-gray-900">{customer.name}</p>
                      <p className="text-xs text-gray-500">{customer.company || customer.email}</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-medium text-gray-900">{formatCurrency(totalSpent)}</p>
                    <p className="text-xs text-gray-500">{customerOrders.length} orders</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )

  const renderOrders = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Sales Orders</h2>
        {canModifyOrders && !isCreating && (
          <button onClick={() => setIsCreating(true)} className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700">
            <Plus className="w-4 h-4 mr-2" /> New Order
          </button>
        )}
      </div>

      {isCreating && (
        <div className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
          <h3 className="text-lg font-semibold text-gray-900">{editingOrder ? 'Edit Order' : 'Create New Order'}</h3>
          <div>
            <label className="block mb-1.5 text-sm font-medium text-gray-700">Customer</label>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg" required>
              <option value="">Select a customer...</option>
              {customers.map(c => <option key={c.id} value={c.id}>{c.name} {c.company ? `(${c.company})` : ''}</option>)}
            </select>
          </div>
          <div>
            <label className="block mb-1.5 text-sm font-medium text-gray-700">Product Name</label>
            <input type="text" value={product} onChange={(e) => setProduct(e.target.value)} placeholder="Type product name..." className="w-full px-4 py-2.5 border border-gray-300 rounded-lg" required />
            {product && inventory.length > 0 && (
              <div className="mt-2 p-2 bg-blue-50 border border-blue-200 rounded text-xs">
                <p className="font-medium text-blue-900">Available in Warehouse:</p>
                <ul className="mt-1 space-y-1">
                  {inventory.filter(i => i.item_name.toLowerCase().includes(product.toLowerCase())).map((item, idx) => (
                    <li key={idx} className="text-blue-700">{item.item_name} - {item.quantity} {item.unit} available {item.location ? `(Loc: ${item.location})` : ''}</li>
                  ))}
                </ul>
                <p className="font-medium text-blue-900 mt-2">Total Available: {getTotalAvailableQuantity(product)} {quantityUnit}</p>
              </div>
            )}
            {stockError && <p className="text-xs mt-1 font-medium text-red-600">{stockError}</p>}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5 text-sm font-medium text-gray-700">Quantity</label>
              <input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`w-full px-4 py-2.5 border rounded-lg ${stockError ? 'border-red-300 bg-red-50' : 'border-gray-300'}`} required />
            </div>
            <div>
              <label className="block mb-1.5 text-sm font-medium text-gray-700">Unit</label>
              <select value={quantityUnit} onChange={(e) => setQuantityUnit(e.target.value)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg">
                <option value="Boxes">Boxes</option><option value="Packs">Packs</option><option value="Bags">Bags</option>
                <option value="Cartons">Cartons</option><option value="Sacks">Sacks</option><option value="Pieces">Pieces</option>
                <option value="Kilograms">Kilograms (kg)</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block mb-1.5 text-sm font-medium text-gray-700">Unit Price (ETB)</label>
              <input type="number" step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg" required />
            </div>
            <div>
              <label className="block mb-1.5 text-sm font-medium text-gray-700">Order Date</label>
              <input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg" required />
            </div>
          </div>
          <div>
            <label className="block mb-1.5 text-sm font-medium text-gray-700">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full px-4 py-2.5 border border-gray-300 rounded-lg">
              <option value="pending">Pending</option><option value="processing">Processing</option>
              <option value="completed">Completed</option><option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="border-t pt-4">
            <h4 className="text-sm font-semibold text-gray-900 mb-3">Delivery Details (For Gate Pass)</h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block mb-1.5 text-sm font-medium text-gray-700">Driver Name</label>
                <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Optional" className="w-full px-4 py-2.5 border border-gray-300 rounded-lg" />
              </div>
              <div>
                <label className="block mb-1.5 text-sm font-medium text-gray-700">Vehicle Plate No.</label>
                <input type="text" value={vehiclePlateNo} onChange={(e) => setVehiclePlateNo(e.target.value)} placeholder="Optional" className="w-full px-4 py-2.5 border border-gray-300 rounded-lg" />
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end space-x-3 pt-4 border-t">
            <button onClick={resetForm} className="px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200">Cancel</button>
            <button onClick={editingOrder ? handleUpdateOrder : handleCreateOrder} disabled={!!stockError} className={`px-4 py-2 text-white rounded-lg ${stockError ? 'bg-gray-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'}`}>
              {editingOrder ? 'Update Order' : 'Create Order'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Order #</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Product</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Quantity</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? <tr><td colSpan={7} className="px-6 py-8 text-center text-gray-500">Loading...</td></tr> :
                orders.length === 0 ? <tr><td colSpan={7} className="px-6 py-8 text-center text-gray-500">No orders yet</td></tr> :
                  orders.map((order) => (
                    <tr key={order.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 font-medium text-gray-900">{order.order_number}</td>
                      <td className="px-6 py-4"><div className="text-sm text-gray-900">{order.customers?.name || 'N/A'}</div><div className="text-xs text-gray-500">{order.customers?.company || 'N/A'}</div></td>
                      <td className="px-6 py-4 text-sm text-gray-700">{order.product}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{order.quantity} {order.quantity_unit || 'Boxes'}</td>
                      <td className="px-6 py-4 text-sm font-medium text-gray-900">{formatCurrency(order.total_amount)}</td>
                      <td className="px-6 py-4"><span className={`px-2.5 py-1 text-xs font-medium rounded-full ${getStatusBadge(order.status)}`}>{order.status.charAt(0).toUpperCase() + order.status.slice(1)}</span></td>
                      <td className="px-6 py-4">
                        <div className="flex items-center space-x-2">
                          {canModifyOrders && (
                            <>
                              <button onClick={() => handleEditOrder(order)} className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition" title="Edit"><Edit2 className="w-4 h-4" /></button>
                              {deleteConfirmId === order.id ? (
                                <div className="flex items-center space-x-1">
                                  <button onClick={() => handleDeleteOrder(order.id)} className="px-2 py-1 text-xs text-white bg-red-600 rounded hover:bg-red-700">Confirm</button>
                                  <button onClick={() => setDeleteConfirmId(null)} className="px-2 py-1 text-xs text-gray-600 bg-gray-100 rounded hover:bg-gray-200">Cancel</button>
                                </div>
                              ) : (
                                <button onClick={() => setDeleteConfirmId(order.id)} className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition" title="Delete"><Trash2 className="w-4 h-4" /></button>
                              )}
                            </>
                          )}
                          {order.status === 'completed' && (
                            <>
                              <button onClick={() => downloadInvoice(order)} className="p-1.5 text-gray-500 hover:text-green-600 hover:bg-green-50 rounded-lg transition" title="Download Invoice"><FileText className="w-4 h-4" /></button>
                              <button onClick={() => handleGenerateGatePass(order)} className="p-1.5 text-gray-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition" title="Print Gate Pass"><Printer className="w-4 h-4" /></button>
                              {order.payment_status !== 'paid' && (
                                <button onClick={() => handleRecordPayment(order.id)} className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition" title="Record Payment"><DollarSign className="w-4 h-4" /></button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderCustomers = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-gray-900">Customers</h2>
        {canModifyOrders && (
          <button onClick={() => setIsCustomerModalOpen(true)} className="flex items-center px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700">
            <UserPlus className="w-4 h-4 mr-2" /> Add Customer
          </button>
        )}
      </div>
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Name</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Company</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Email</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Phone</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Total Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {customers.length === 0 ? <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">No customers yet</td></tr> :
                customers.map((customer) => {
                  const customerOrders = orders.filter(o => o.customer_id === customer.id && o.status === 'completed')
                  const totalSpent = customerOrders.reduce((sum, o) => sum + o.total_amount, 0)
                  return (
                    <tr key={customer.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center text-white font-semibold text-sm">{customer.name.charAt(0).toUpperCase()}</div>
                          <span className="text-sm font-medium text-gray-900">{customer.name}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-600">{customer.company || '-'}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{customer.email || '-'}</td>
                      <td className="px-6 py-4 text-sm text-gray-600">{customer.phone || '-'}</td>
                      <td className="px-6 py-4 text-sm font-medium text-gray-900">{formatCurrency(totalSpent)} <span className="text-xs text-gray-500">({customerOrders.length} orders)</span></td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderInvoices = () => (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Invoices</h2>
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Invoice #</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Order #</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {completedOrders.length === 0 ? <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-500">No invoices yet (complete an order to generate an invoice)</td></tr> :
                completedOrders.map((order) => (
                  <tr key={order.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">INV-{order.order_number}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{order.order_number}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{order.customers?.name || 'N/A'}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{new Date(order.order_date).toLocaleDateString()}</td>
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{formatCurrency(order.total_amount * 1.15)}</td>
                    <td className="px-6 py-4">
                      <button onClick={() => downloadInvoice(order)} className="p-1.5 text-gray-500 hover:text-green-600 hover:bg-green-50 rounded-lg transition" title="Download Invoice CSV"><FileText className="w-4 h-4" /></button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderGatePasses = () => (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Gate Passes</h2>
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Gate Pass #</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Order #</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Driver</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Vehicle</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {completedOrders.filter(o => o.driver_name || o.vehicle_plate_no).length === 0 ?
                <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-500">No gate passes yet (add driver details to a completed order)</td></tr> :
                completedOrders.filter(o => o.driver_name || o.vehicle_plate_no).map((order) => (
                  <tr key={order.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">GP-{order.order_number}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{order.order_number}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{order.customers?.name || 'N/A'}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{order.driver_name || '-'}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{order.vehicle_plate_no || '-'}</td>
                    <td className="px-6 py-4">
                      <button onClick={() => handleGenerateGatePass(order)} className="p-1.5 text-gray-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition" title="Print Gate Pass"><Printer className="w-4 h-4" /></button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  const renderPayments = () => (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Payment Receipts</h2>
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Receipt #</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Customer</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Method</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Amount</th>
                <th scope="col" className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {payments.length === 0 ? <tr><td colSpan={5} className="px-6 py-8 text-center text-gray-500">No payments recorded yet</td></tr> :
                payments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{payment.receipt_number}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{payment.customers?.name || 'N/A'}</td>
                    <td className="px-6 py-4"><span className="px-2.5 py-1 text-xs font-medium rounded-full bg-blue-100 text-blue-700">{payment.payment_method}</span></td>
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">{formatCurrency(payment.amount_paid)}</td>
                    <td className="px-6 py-4 text-sm text-gray-600">{new Date(payment.created_at).toLocaleString()}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Sales Management</h1>
        <p className="mt-1 text-sm text-gray-500">Customer management and sales orders</p>
      </div>

      {/* ✅ Navigation now lives ONLY in the sidebar; the page just renders the active view */}
      {view === 'dashboard' && renderDashboard()}
      {view === 'orders' && renderOrders()}
      {view === 'customers' && renderCustomers()}
      {view === 'invoices' && renderInvoices()}
      {view === 'gatepasses' && renderGatePasses()}
      {view === 'payments' && renderPayments()}

      <AddCustomerModal
        isOpen={isCustomerModalOpen}
        onClose={() => setIsCustomerModalOpen(false)}
        onCustomerAdded={fetchData}
      />
      <PaymentReceiptModal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        orderId={selectedOrderId || ''}
        onPaymentRecorded={fetchData}
      />
    </div>
  )
}

export default SalesPage